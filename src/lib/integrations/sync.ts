import "server-only";
import { eq } from "drizzle-orm";
import type { Currency, StoreBlueprint } from "@/lib/blueprint/schema";
import type { Db } from "@/lib/db/client";
import { orders, stores, type OrderRow, type PlatformLink, type StoreRow } from "@/lib/db/schema";
import { fromMinor } from "@/lib/money";
import { getAdapter } from "./index";
import { credentialsFor, getIntegration, markStatus } from "./repo";
import { PlatformError, type PushLine, type PushOrder } from "./types";

export type BuildResult = { ok: true; order: PushOrder } | { ok: false; error: string };

/**
 * Turn one of our COD orders into the platform's lines. Totals always add up
 * to exactly what the shopper agreed to: the last line absorbs rounding.
 * - A bundle tier mapped to its own platform variant is 1 of that variant,
 *   unless the shopper picked a different choice than that pack is made of.
 * - Otherwise the chosen variant (or the default one) × qty.
 * - The post-purchase extra unit is a line of the same variant.
 * - The order-bump add-on is a custom line.
 */
export function buildPushOrder(order: OrderRow, bp: StoreBlueprint, link: PlatformLink): BuildResult {
  const cur = order.currency as Currency;
  const major = (m: number) => fromMinor(m, cur);
  const base = link.variantMap._default;
  // A picked colour/size with no mapping must stop here: sending the default would ship the wrong item.
  const variant = order.variantId ? link.variantMap[order.variantId] : base;
  if (order.variantId && !variant) return { ok: false, error: "unmapped_variant" };
  // Packs are mapped per bundle, not per choice, so they only stand for the default choice.
  const packFits = !order.variantId || variant?.id === base?.id;
  const tierRef = order.tierId && packFits ? link.tierMap[order.tierId] : undefined;
  if (!variant && !tierRef) return { ok: false, error: "unmapped_variant" };

  const goods = order.subtotal - order.discount; // product money, minor units, upsell included
  const baseQty = order.qty - order.upsellQty;
  const raw: { line: Omit<PushLine, "unitPrice">; units: number }[] = [];
  if (tierRef) raw.push({ line: { variant: tierRef, productId: link.productId, qty: 1, title: tierRef.title || link.productTitle }, units: baseQty });
  else raw.push({ line: { variant: variant!, productId: link.productId, qty: baseQty, title: variant!.title || link.productTitle }, units: baseQty });
  if (order.upsellQty > 0) {
    if (!variant) return { ok: false, error: "unmapped_variant" };
    raw.push({ line: { variant, productId: link.productId, qty: order.upsellQty, title: variant.title || link.productTitle }, units: order.upsellQty });
  }

  // Split `goods` (minor units) across lines by units; the last line takes the remainder.
  // A line whose share doesn't divide by its qty becomes two lines one minor unit
  // apart (e.g. 100.00 over 3 = 2 × 33.33 + 1 × 33.34), so the total stays exact.
  const lines: PushLine[] = [];
  let left = goods;
  raw.forEach((r, i) => {
    const share = i === raw.length - 1 ? left : Math.round((goods * r.units) / order.qty);
    left -= share;
    const unit = Math.floor(share / r.line.qty);
    const extra = share - unit * r.line.qty;
    if (r.line.qty - extra > 0) lines.push({ ...r.line, qty: r.line.qty - extra, unitPrice: major(unit) });
    if (extra > 0) lines.push({ ...r.line, qty: extra, unitPrice: major(unit + 1) });
  });

  if (order.bump > 0) {
    lines.push({ variant: { id: "" }, productId: "", qty: 1, unitPrice: major(order.bump), title: order.bumpLabel || "Add-on", custom: true });
  }

  const note = [
    `COD order ${order.id} from ${bp.product.name}.`,
    order.variantLabel ? `Option: ${order.variantLabel}.` : "",
    order.nationalAddress ? `National address: ${order.nationalAddress}.` : "",
    order.bump > 0 ? `Add-on: ${order.bumpLabel ?? ""} (${major(order.bump)} ${cur}).` : "",
    order.isGift ? `Gift${order.giftNote ? `: ${order.giftNote}` : ""}.` : "",
    "Collect cash on delivery.",
  ]
    .filter(Boolean)
    .join(" ");

  return {
    ok: true,
    order: {
      ref: order.id,
      currency: cur,
      customer: { name: order.customerName, phone: order.phone, city: order.city, address: order.address, country: order.phoneCountry ?? undefined, nationalAddress: order.nationalAddress ?? undefined },
      lines,
      shipping: major(order.shipping),
      total: major(order.total),
      note: note.slice(0, 1000),
    },
  };
}

function setSync(db: Db, id: string, patch: Partial<Pick<OrderRow, "syncStatus" | "externalOrderId" | "syncError" | "syncAttempts">>) {
  db.update(orders).set({ ...patch, updatedAt: new Date() }).where(eq(orders.id, id)).run();
}

/** Whether a confirmed order should go to the platform. */
export function wantsSync(store: Pick<StoreRow, "platformLink">): boolean {
  return Boolean(store.platformLink?.syncOrders);
}

/**
 * Copy one order into the merchant's platform admin. Safe to call again: an
 * order that is already synced is left alone, and Shopify is checked for our
 * tag before creating. Returns the order's sync status afterwards.
 */
export async function syncOrder(db: Db, orderId: string): Promise<OrderRow["syncStatus"]> {
  const order = db.select().from(orders).where(eq(orders.id, orderId)).get();
  if (!order) return "none";
  if (order.syncStatus === "synced") return "synced";
  const store = db.select().from(stores).where(eq(stores.id, order.storeId)).get();
  const link = store?.platformLink;
  const bp = store?.published;
  if (!store || !link || !bp) return order.syncStatus;
  const integ = getIntegration(db, link.integrationId);
  if (!integ || integ.merchantId !== store.merchantId) {
    setSync(db, order.id, { syncStatus: "needs_setup", syncError: "platform_not_connected" });
    return "needs_setup";
  }
  const built = buildPushOrder(order, bp, link);
  if (!built.ok) {
    setSync(db, order.id, { syncStatus: "needs_setup", syncError: built.error });
    return "needs_setup";
  }
  setSync(db, order.id, { syncStatus: "pending", syncAttempts: order.syncAttempts + 1 });
  try {
    const creds = await credentialsFor(db, integ);
    const res = await getAdapter(integ.platform, integ.mode).createOrder(creds, built.order);
    if (res.ok) {
      setSync(db, order.id, { syncStatus: "synced", externalOrderId: res.externalId, syncError: null });
      return "synced";
    }
    const status = res.needsSetup ? "needs_setup" : "failed";
    setSync(db, order.id, { syncStatus: status, syncError: res.error });
    return status;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "sync_failed";
    if (e instanceof PlatformError && e.status === 401) markStatus(db, integ.id, "needs_reconnect", msg);
    setSync(db, order.id, { syncStatus: "failed", syncError: msg.slice(0, 300) });
    return "failed";
  }
}

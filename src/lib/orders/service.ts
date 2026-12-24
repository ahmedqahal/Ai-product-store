import { createHash } from "node:crypto";
import { and, count, desc, eq, gte, ne } from "drizzle-orm";
import { customAlphabet } from "nanoid";
import { z } from "zod";
import type { Db } from "@/lib/db/client";
import { idempotencyKeys, orders, otpChallenges, stores, type OrderRow } from "@/lib/db/schema";
import { CURRENCY_COUNTRY, scoreCodOrder } from "@/lib/cod-shield/score";
import { findUsableChallenge } from "@/lib/cod-shield/otp";
import { findVariant, shopVariants } from "@/lib/blueprint/variants";
import { nationalAddressMode, normalizeNationalAddress } from "./national-address";
import { computeTotals, findCityRule, toMinor } from "@/lib/money";
import { getStoreBySlug } from "@/lib/stores/repo";
import { verifyAttribution } from "@/lib/growth/storefront";
import { normalizePhone } from "./phone";

const orderId = customAlphabet("0123456789ABCDEFGHJKLMNPQRSTUVWXYZ", 10);

export const CodOrderInput = z.object({
  slug: z.string().min(1).max(80),
  tierId: z.string().max(20).nullish(),
  qty: z.number().int().min(1).max(50).optional(),
  variantId: z.string().max(40).nullish(),
  /** Required when the store has COD phone verification on. */
  otpChallengeId: z.string().max(40).nullish(),
  /** Phase 2 choices. Amounts always come from the published blueprint. */
  bump: z.boolean().optional(),
  offer: z.enum(["exit"]).nullish(),
  gift: z.object({ note: z.string().trim().max(200).default("") }).nullish(),
  /** Phase 5: anonymous attribution, re-checked on the server. Not part of the request hash. */
  attribution: z
    .object({
      visitorId: z.string().max(40).nullish(),
      abTestId: z.string().max(40).nullish(),
      utmSource: z.string().max(60).nullish(),
      utmCampaign: z.string().max(60).nullish(),
    })
    .nullish(),
  customer: z.object({
    name: z.string().trim().min(2).max(80),
    phone: z.string().trim().min(6).max(24),
    city: z.string().trim().min(2).max(60),
    address: z.string().trim().min(3).max(300),
    nationalAddress: z.string().trim().max(20).nullish(),
  }),
});
export type CodOrderInput = z.infer<typeof CodOrderInput>;

export const IdempotencyKey = z.string().min(8).max(100).regex(/^[A-Za-z0-9_\-:.]+$/);

export type CreateOrderResult =
  | { kind: "created"; order: OrderRow }
  | { kind: "replayed"; order: OrderRow }
  | { kind: "error"; status: 400 | 404 | 409 | 422; code: string; message?: string };

function hashRequest(input: CodOrderInput): string {
  // Stable field order so a retry with the same body hashes identically.
  const canonical = JSON.stringify([
    input.slug, input.tierId ?? null, input.qty ?? null, input.variantId ?? null,
    input.customer.name, input.customer.phone, input.customer.city, input.customer.address,
    input.otpChallengeId ?? null, input.bump ?? false, input.offer ?? null, input.gift?.note ?? null,
    input.customer.nationalAddress ?? null,
  ]);
  return createHash("sha256").update(canonical).digest("hex");
}

/**
 * Create a COD order exactly once per idempotency key.
 * - Same key + same body  -> returns the original order (safe retry).
 * - Same key + different body -> 409, never a second order.
 * Prices are computed server-side from the published blueprint.
 */
export function createCodOrder(db: Db, input: CodOrderInput, idemKey: string): CreateOrderResult {
  const scopedKey = `order:${input.slug}:${idemKey}`;
  const requestHash = hashRequest(input);

  const existing = db.select().from(idempotencyKeys).where(eq(idempotencyKeys.key, scopedKey)).get();
  if (existing) {
    if (existing.requestHash !== requestHash) return { kind: "error", status: 409, code: "idempotency_key_reused" };
    const order = db.select().from(orders).where(eq(orders.id, existing.resourceId)).get();
    if (order) return { kind: "replayed", order };
  }

  const store = getStoreBySlug(db, input.slug);
  const bp = store?.published;
  if (!store || !bp) return { kind: "error", status: 404, code: "store_not_found" };
  if (!bp.checkout.paymentMethods.includes("cod")) return { kind: "error", status: 422, code: "cod_disabled" };

  const country = CURRENCY_COUNTRY[bp.product.currency] ?? "SA";
  const phone = normalizePhone(input.customer.phone, country);
  if (!phone.ok) return { kind: "error", status: 422, code: "invalid_phone" };

  // A store with colours/sizes never takes an order without knowing which one to ship.
  const variant = findVariant(bp, input.variantId);
  if (!variant && shopVariants(bp).length) {
    return { kind: "error", status: 422, code: input.variantId ? "invalid_variant" : "variant_required" };
  }

  const naMode = nationalAddressMode(bp);
  const naRaw = naMode === "off" ? "" : (input.customer.nationalAddress ?? "").trim();
  const nationalAddress = naRaw ? normalizeNationalAddress(naRaw) : null;
  if (naRaw && !nationalAddress) return { kind: "error", status: 422, code: "invalid_national_address" };
  if (naMode === "required" && !nationalAddress) return { kind: "error", status: 422, code: "national_address_required" };

  // COD Shield: phone verification gate.
  const otpEnabled = bp.checkout.codOtp.enabled;
  let otpVerified = false;
  if (otpEnabled) {
    const challenge = input.otpChallengeId ? findUsableChallenge(db, input.otpChallengeId, store.id, phone.e164) : undefined;
    if (!challenge) return { kind: "error", status: 422, code: "otp_required" };
    otpVerified = true;
  }

  if (input.offer === "exit" && !bp.offers.exitIntent.enabled) return { kind: "error", status: 422, code: "offer_unavailable" };
  const totals = computeTotals(bp, { variantId: variant?.id, tierId: input.tierId, qty: input.qty, city: input.customer.city, bump: input.bump, offer: input.offer });
  const isGift = Boolean(input.gift) && bp.offers.gift.enabled;

  const since = new Date(Date.now() - 24 * 60 * 60_000);
  const recent = db
    .select({ n: count() })
    .from(orders)
    .where(and(eq(orders.storeId, store.id), eq(orders.phone, phone.e164), gte(orders.createdAt, since), ne(orders.status, "cancelled")))
    .get();

  const risk = scoreCodOrder({
    phone: { country: phone.country, flags: phone.flags },
    storeCountry: country,
    customerName: input.customer.name,
    city: input.customer.city,
    address: input.customer.address,
    servedCities: bp.shipping.cities.map((c) => c.city),
    qty: totals.qty,
    totalMinor: totals.total,
    unitPriceMinor: totals.unitPrice,
    recentOrdersSamePhone: recent?.n ?? 0,
    otpEnabled,
    otpVerified,
  });
  const confirmationStatus = risk.riskLevel === "high" ? "flagged" : otpVerified ? "otp_verified" : "unverified";
  const attr = verifyAttribution(db, store, input.attribution ?? {});

  try {
    // Transaction + primary key on the idempotency row make concurrent
    // duplicate submissions resolve to one order.
    const order = db.transaction((tx) => {
      const created = tx
        .insert(orders)
        .values({
          id: `ORD-${orderId()}`,
          storeId: store.id,
          paymentMethod: "cod",
          paymentStatus: "unpaid",
          customerName: input.customer.name,
          phone: phone.e164,
          phoneCountry: phone.country,
          city: input.customer.city,
          address: input.customer.address,
          nationalAddress,
          tierId: totals.tierId,
          variantId: variant?.id ?? null,
          variantLabel: variant?.label ?? null,
          qty: totals.qty,
          currency: totals.currency,
          unitPrice: totals.unitPrice,
          subtotal: totals.subtotal,
          discount: totals.discount,
          shipping: totals.shipping,
          bump: totals.bump,
          bumpLabel: totals.bump > 0 ? bp.offers.orderBump.label : null,
          offer: input.offer ?? null,
          isGift,
          giftNote: isGift ? input.gift?.note || null : null,
          total: totals.total,
          flags: risk.flags,
          riskScore: risk.riskScore,
          riskLevel: risk.riskLevel,
          confirmationStatus,
          locale: bp.locale,
          visitorId: attr.visitorId,
          abTestId: attr.abTestId,
          abArm: attr.abArm,
          utmSource: attr.utmSource,
          utmCampaign: attr.utmCampaign,
        })
        .returning()
        .get();
      if (otpEnabled && input.otpChallengeId) {
        // One verified code buys one order.
        tx.update(otpChallenges).set({ consumedAt: new Date() }).where(eq(otpChallenges.id, input.otpChallengeId)).run();
      }
      tx.insert(idempotencyKeys).values({ key: scopedKey, requestHash, resourceId: created.id }).run();
      return created;
    });
    return { kind: "created", order };
  } catch (err) {
    // Lost a race with an identical request: return the winner.
    const winner = db.select().from(idempotencyKeys).where(eq(idempotencyKeys.key, scopedKey)).get();
    if (winner) {
      if (winner.requestHash !== requestHash) return { kind: "error", status: 409, code: "idempotency_key_reused" };
      const order = db.select().from(orders).where(eq(orders.id, winner.resourceId)).get();
      if (order) return { kind: "replayed", order };
    }
    throw err;
  }
}

export function getOrder(db: Db, id: string): OrderRow | undefined {
  return db.select().from(orders).where(eq(orders.id, id)).get();
}

export const TRIAGE_ACTIONS = ["confirm", "hold", "cancel", "ship", "deliver", "return", "undo"] as const;
export type TriageAction = (typeof TRIAGE_ACTIONS)[number];

type Status = OrderRow["status"];

/** Which steps each status allows. Cancelled is final; delivery steps can be undone one at a time. */
export const ALLOWED_ACTIONS: Record<Status, readonly TriageAction[]> = {
  pending_confirmation: ["confirm", "hold", "cancel"],
  confirmed: ["confirm", "ship", "hold", "cancel"],
  shipped: ["deliver", "return", "undo"],
  delivered: ["return", "undo"],
  returned: ["undo"],
  cancelled: [],
};

/** Order fields a step changes. COD cash counts as collected on delivery, and as given back on a later return. */
function patchFor(order: OrderRow, action: TriageAction, now: Date, trackingNumber?: string): Partial<OrderRow> {
  switch (action) {
    case "confirm":
      return { status: "confirmed", confirmationStatus: "confirmed" };
    case "hold":
      return { status: "pending_confirmation", confirmationStatus: "flagged" };
    case "cancel":
      return { status: "cancelled" };
    case "ship":
      return { status: "shipped", shippedAt: now, trackingNumber: trackingNumber?.trim() || null };
    case "deliver":
      return { status: "delivered", deliveredAt: now, paymentStatus: "paid" };
    case "return":
      // Refused at the door: nothing was ever paid.
      return { status: "returned", returnedAt: now, paymentStatus: order.status === "delivered" ? "refunded" : "unpaid" };
    case "undo":
      if (order.status === "shipped") return { status: "confirmed", shippedAt: null, trackingNumber: null };
      if (order.status === "returned" && order.deliveredAt) return { status: "delivered", returnedAt: null, paymentStatus: "paid" };
      return { status: "shipped", deliveredAt: null, returnedAt: null, paymentStatus: "unpaid" };
  }
}

/** Move an order one step: confirm, hold or cancel before shipping, then ship, deliver or return. */
export function triageOrder(
  db: Db,
  id: string,
  action: TriageAction,
  merchantId: string,
  opts: { trackingNumber?: string; now?: Date } = {},
): OrderRow | { error: "not_found" | "not_allowed" } {
  const order = getOrder(db, id);
  // Another merchant's order looks exactly like a missing one.
  if (!order || !ownsStore(db, order.storeId, merchantId)) return { error: "not_found" };
  if (!ALLOWED_ACTIONS[order.status].includes(action)) return { error: "not_allowed" };
  const now = opts.now ?? new Date();
  const patch = patchFor(order, action, now, opts.trackingNumber);
  // The status check in WHERE stops two open tabs from applying a step twice.
  return (
    db
      .update(orders)
      .set({ ...patch, updatedAt: now })
      .where(and(eq(orders.id, id), eq(orders.status, order.status)))
      .returning()
      .get() ?? { error: "not_allowed" }
  );
}

/** The merchant adds or fixes the national address, e.g. after calling the customer. Empty clears it. */
export function setNationalAddress(
  db: Db,
  id: string,
  raw: string,
  merchantId: string,
): OrderRow | { error: "not_found" | "not_allowed" | "invalid_national_address" } {
  const order = getOrder(db, id);
  if (!order || !ownsStore(db, order.storeId, merchantId)) return { error: "not_found" };
  if (order.status !== "pending_confirmation" && order.status !== "confirmed") return { error: "not_allowed" };
  const value = raw.trim() ? normalizeNationalAddress(raw) : null;
  if (raw.trim() && !value) return { error: "invalid_national_address" };
  return db.update(orders).set({ nationalAddress: value, updatedAt: new Date() }).where(eq(orders.id, id)).returning().get()!;
}

function ownsStore(db: Db, storeId: string, merchantId: string): boolean {
  return Boolean(db.select({ id: stores.id }).from(stores).where(and(eq(stores.id, storeId), eq(stores.merchantId, merchantId))).get());
}

/** Recent orders across this merchant's stores, newest first. */
export function listRecentOrders(db: Db, merchantId: string, limit = 200): OrderRow[] {
  return db
    .select({ o: orders })
    .from(orders)
    .innerJoin(stores, eq(stores.id, orders.storeId))
    .where(eq(stores.merchantId, merchantId))
    .orderBy(desc(orders.createdAt))
    .limit(limit)
    .all()
    .map((r) => r.o);
}

export const UPSELL_WINDOW_MS = 15 * 60_000;

/**
 * Post-purchase upsell on the receipt: add one more unit at the store's
 * upsell discount. Only while the COD order is still pending, within 15
 * minutes, once per order. Prices come from the published blueprint.
 */
export function addUpsell(
  db: Db,
  id: string,
  now = new Date(),
): OrderRow | { error: "not_found" | "not_available" | "already_added" | "expired" } {
  const order = getOrder(db, id);
  if (!order) return { error: "not_found" };
  const store = db.select().from(stores).where(eq(stores.id, order.storeId)).get();
  const bp = store?.published;
  if (!bp || !bp.offers.postPurchase.enabled || order.status !== "pending_confirmation") return { error: "not_available" };
  if (order.upsellQty > 0) return { error: "already_added" };
  if (!upsellAvailable(order, bp, now)) return { error: "expired" };

  const offer = upsellOffer(bp, order.unitPrice);
  const subtotal = order.subtotal + order.unitPrice;
  const discount = order.discount + (order.unitPrice - offer.price);
  // The extra unit may cross the free-shipping threshold for this city.
  const freeAbove = findCityRule(bp, order.city)?.freeAbove ?? bp.shipping.freeAbove;
  const goods = subtotal - discount + order.bump;
  const shipping = freeAbove !== undefined && freeAbove > 0 && goods >= toMinor(freeAbove, bp.product.currency) ? 0 : order.shipping;
  return db
    .update(orders)
    .set({
      upsellQty: 1,
      qty: order.qty + 1,
      subtotal,
      discount,
      shipping,
      total: goods + shipping,
      updatedAt: now,
    })
    .where(and(eq(orders.id, id), eq(orders.upsellQty, 0)))
    .returning()
    .get() ?? { error: "already_added" };
}

/** Whether the receipt should offer the upsell right now. Same rules as addUpsell. */
export function upsellAvailable(order: OrderRow, bp: { offers: { postPurchase: { enabled: boolean } } }, now = new Date()): boolean {
  return (
    bp.offers.postPurchase.enabled &&
    order.status === "pending_confirmation" &&
    order.upsellQty === 0 &&
    now.getTime() - order.createdAt.getTime() <= UPSELL_WINDOW_MS
  );
}

/** Price (minor units) of one extra unit on the receipt. */
export function upsellOffer(bp: { offers: { postPurchase: { discountPct: number } } }, unitPrice: number) {
  const pct = bp.offers.postPurchase.discountPct;
  return { pct, price: unitPrice - Math.round((unitPrice * pct) / 100) };
}

/**
 * Real recent orders for the storefront toast: city and age only, never
 * names or phones. Empty when the toast is off or there are none.
 */
export function recentOrdersForToast(db: Db, storeId: string, now = new Date()): { city: string; minutesAgo: number }[] {
  const since = new Date(now.getTime() - 48 * 60 * 60_000);
  return db
    .select({ city: orders.city, createdAt: orders.createdAt })
    .from(orders)
    .where(and(eq(orders.storeId, storeId), gte(orders.createdAt, since), ne(orders.status, "cancelled")))
    .orderBy(desc(orders.createdAt))
    .limit(5)
    .all()
    .map((o) => ({ city: o.city, minutesAgo: Math.max(1, Math.round((now.getTime() - o.createdAt.getTime()) / 60_000)) }));
}

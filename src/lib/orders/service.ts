import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { customAlphabet } from "nanoid";
import { z } from "zod";
import type { Db } from "@/lib/db/client";
import { idempotencyKeys, orders, type OrderRow } from "@/lib/db/schema";
import { computeTotals } from "@/lib/money";
import { getStoreBySlug } from "@/lib/stores/repo";
import { normalizePhone } from "./phone";

const orderId = customAlphabet("0123456789ABCDEFGHJKLMNPQRSTUVWXYZ", 10);

export const CodOrderInput = z.object({
  slug: z.string().min(1).max(80),
  tierId: z.string().max(20).nullish(),
  qty: z.number().int().min(1).max(50).optional(),
  variantId: z.string().max(40).nullish(),
  customer: z.object({
    name: z.string().trim().min(2).max(80),
    phone: z.string().trim().min(6).max(24),
    city: z.string().trim().min(2).max(60),
    address: z.string().trim().min(3).max(300),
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

  const country = bp.product.currency === "AED" ? "AE" : bp.product.currency === "KWD" ? "KW"
    : bp.product.currency === "QAR" ? "QA" : bp.product.currency === "BHD" ? "BH"
    : bp.product.currency === "OMR" ? "OM" : bp.product.currency === "EGP" ? "EG" : "SA";
  const phone = normalizePhone(input.customer.phone, country);
  if (!phone.ok) return { kind: "error", status: 422, code: "invalid_phone" };

  if (input.variantId && bp.product.variants.length && !bp.product.variants.some((v) => v.id === input.variantId)) {
    return { kind: "error", status: 422, code: "invalid_variant" };
  }

  const totals = computeTotals(bp, { tierId: input.tierId, qty: input.qty, city: input.customer.city });
  const flags = [...phone.flags];
  if (input.customer.address.length < 8) flags.push("short_address");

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
          tierId: totals.tierId,
          variantId: input.variantId ?? null,
          qty: totals.qty,
          currency: totals.currency,
          unitPrice: totals.unitPrice,
          subtotal: totals.subtotal,
          discount: totals.discount,
          shipping: totals.shipping,
          total: totals.total,
          flags,
          locale: bp.locale,
        })
        .returning()
        .get();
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

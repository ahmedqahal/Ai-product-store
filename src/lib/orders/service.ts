import { createHash } from "node:crypto";
import { and, count, desc, eq, gte, ne } from "drizzle-orm";
import { customAlphabet } from "nanoid";
import { z } from "zod";
import type { Db } from "@/lib/db/client";
import { idempotencyKeys, orders, otpChallenges, stores, type OrderRow } from "@/lib/db/schema";
import { CURRENCY_COUNTRY, scoreCodOrder } from "@/lib/cod-shield/score";
import { findUsableChallenge } from "@/lib/cod-shield/otp";
import { computeTotals } from "@/lib/money";
import { getStoreBySlug } from "@/lib/stores/repo";
import { normalizePhone } from "./phone";

const orderId = customAlphabet("0123456789ABCDEFGHJKLMNPQRSTUVWXYZ", 10);

export const CodOrderInput = z.object({
  slug: z.string().min(1).max(80),
  tierId: z.string().max(20).nullish(),
  qty: z.number().int().min(1).max(50).optional(),
  variantId: z.string().max(40).nullish(),
  /** Required when the store has COD phone verification on. */
  otpChallengeId: z.string().max(40).nullish(),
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
    input.otpChallengeId ?? null,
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

  if (input.variantId && bp.product.variants.length && !bp.product.variants.some((v) => v.id === input.variantId)) {
    return { kind: "error", status: 422, code: "invalid_variant" };
  }

  // COD Shield: phone verification gate.
  const otpEnabled = bp.checkout.codOtp.enabled;
  let otpVerified = false;
  if (otpEnabled) {
    const challenge = input.otpChallengeId ? findUsableChallenge(db, input.otpChallengeId, store.id, phone.e164) : undefined;
    if (!challenge) return { kind: "error", status: 422, code: "otp_required" };
    otpVerified = true;
  }

  const totals = computeTotals(bp, { tierId: input.tierId, qty: input.qty, city: input.customer.city });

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
          flags: risk.flags,
          riskScore: risk.riskScore,
          riskLevel: risk.riskLevel,
          confirmationStatus,
          locale: bp.locale,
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

export const TRIAGE_ACTIONS = ["confirm", "hold", "cancel"] as const;
export type TriageAction = (typeof TRIAGE_ACTIONS)[number];

/** Merchant triage before shipping. Cancelled/shipped orders are final here. */
export function triageOrder(
  db: Db,
  id: string,
  action: TriageAction,
  merchantId: string,
): OrderRow | { error: "not_found" | "not_allowed" } {
  const order = getOrder(db, id);
  // Another merchant's order looks exactly like a missing one.
  if (!order || !ownsStore(db, order.storeId, merchantId)) return { error: "not_found" };
  if (order.status !== "pending_confirmation" && order.status !== "confirmed") return { error: "not_allowed" };
  const patch =
    action === "confirm"
      ? { status: "confirmed" as const, confirmationStatus: "confirmed" as const }
      : action === "hold"
        ? { status: "pending_confirmation" as const, confirmationStatus: "flagged" as const }
        : { status: "cancelled" as const };
  return db.update(orders).set({ ...patch, updatedAt: new Date() }).where(eq(orders.id, id)).returning().get()!;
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

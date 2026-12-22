import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { and, desc, eq, lte } from "drizzle-orm";
import { customAlphabet } from "nanoid";
import type { Db } from "@/lib/db/client";
import { stores, webhookDeliveries, type OrderRow, type StoreRow, type WebhookDeliveryRow } from "@/lib/db/schema";
import { assertPublicUrl } from "@/lib/media/import-url";

/**
 * Signed outbound webhooks.
 *
 * Each POST carries:
 *   x-op-webhook-id         delivery id (dedupe on your side)
 *   x-op-webhook-event      e.g. order.created
 *   x-op-webhook-timestamp  unix seconds
 *   x-op-webhook-signature  v1=<hex HMAC-SHA256(secret, `${timestamp}.${body}`)>
 *
 * Receivers should check the signature with a constant-time compare and
 * reject timestamps older than 5 minutes. Failed deliveries are retried with
 * backoff (1m, 5m, 30m, 2h, 6h), then marked failed.
 */

export const WEBHOOK_EVENTS = ["order.created", "order.updated", "test.ping"] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

const deliveryId = customAlphabet("0123456789abcdefghijklmnopqrstuvwxyz", 16);
export const BACKOFF_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3600_000, 6 * 3600_000];
export const MAX_ATTEMPTS = BACKOFF_MS.length + 1;

export const newSecret = () => `whsec_${randomBytes(24).toString("base64url")}`;

export function sign(secret: string, timestamp: number, body: string): string {
  return `v1=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

/** The store's secret, created on first use. */
export function ensureSecret(db: Db, store: StoreRow): string {
  if (store.webhookSecret) return store.webhookSecret;
  const secret = newSecret();
  db.update(stores).set({ webhookSecret: secret }).where(eq(stores.id, store.id)).run();
  return secret;
}

export function rotateSecret(db: Db, storeId: string): string {
  const secret = newSecret();
  db.update(stores).set({ webhookSecret: secret }).where(eq(stores.id, storeId)).run();
  return secret;
}

/** What a receiver gets for an order. Same fields as the CSV export, no internal ids beyond the order id. */
export function orderPayload(order: OrderRow) {
  return {
    id: order.id,
    storeId: order.storeId,
    status: order.status,
    confirmationStatus: order.confirmationStatus,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    customer: { name: order.customerName, phone: order.phone, city: order.city, address: order.address, nationalAddress: order.nationalAddress },
    items: { qty: order.qty, tierId: order.tierId, variantId: order.variantId, variant: order.variantLabel, unitPrice: order.unitPrice, addOn: order.bumpLabel, addOnPrice: order.bump, gift: order.isGift, giftNote: order.giftNote },
    amounts: { currency: order.currency, subtotal: order.subtotal, discount: order.discount, shipping: order.shipping, total: order.total, minorUnits: true },
    risk: { score: order.riskScore, level: order.riskLevel },
    source: { utmSource: order.utmSource, utmCampaign: order.utmCampaign, abTestId: order.abTestId, abArm: order.abArm },
    delivery: {
      trackingNumber: order.trackingNumber,
      shippedAt: order.shippedAt?.toISOString() ?? null,
      deliveredAt: order.deliveredAt?.toISOString() ?? null,
      returnedAt: order.returnedAt?.toISOString() ?? null,
    },
    createdAt: order.createdAt.toISOString(),
  };
}

/** Queue a delivery if the store has a webhook URL. Returns the delivery id or null. */
export function enqueue(db: Db, store: StoreRow, event: WebhookEvent, data: unknown, now = new Date()): string | null {
  // Order events follow the live store; a test ping uses what the merchant just typed.
  const url = event === "test.ping" ? store.draft.growth.outboundWebhookUrl : store.published?.growth.outboundWebhookUrl || store.draft.growth.outboundWebhookUrl;
  if (!url) return null;
  ensureSecret(db, store);
  const id = `wh_${deliveryId()}`;
  const payload = JSON.stringify({ id, event, createdAt: now.toISOString(), data });
  db.insert(webhookDeliveries).values({ id, storeId: store.id, event, url, payload, nextAttemptAt: now, createdAt: now, updatedAt: now }).run();
  return id;
}

export type Sender = (url: string, init: { headers: Record<string, string>; body: string }) => Promise<{ status: number }>;

const httpSender: Sender = async (url, init) => {
  await assertPublicUrl(url); // re-checked every attempt: DNS can change
  const res = await fetch(url, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(5000), headers: init.headers, body: init.body });
  await res.body?.cancel().catch(() => {});
  return { status: res.status };
};

/** Try one delivery now. 2xx = delivered; anything else schedules a retry or gives up. */
export async function attempt(db: Db, d: WebhookDeliveryRow, send: Sender = httpSender, now = new Date()): Promise<WebhookDeliveryRow> {
  const store = db.select().from(stores).where(eq(stores.id, d.storeId)).get();
  const secret = store ? ensureSecret(db, store) : "";
  const ts = Math.floor(now.getTime() / 1000);
  let status: number | null = null;
  let error: string | null = null;
  try {
    status = (
      await send(d.url, {
        headers: {
          "content-type": "application/json",
          "user-agent": "OneProductStore-Webhooks/1.0",
          "x-op-webhook-id": d.id,
          "x-op-webhook-event": d.event,
          "x-op-webhook-timestamp": String(ts),
          "x-op-webhook-signature": sign(secret, ts, d.payload),
        },
        body: d.payload,
      })
    ).status;
    if (status < 200 || status >= 300) error = `http_${status}`;
  } catch (e) {
    error = e instanceof Error ? e.message.slice(0, 200) : "send_failed";
  }
  const attempts = d.attempts + 1;
  const delivered = !error;
  const giveUp = !delivered && attempts >= MAX_ATTEMPTS;
  return db
    .update(webhookDeliveries)
    .set({
      attempts,
      status: delivered ? "delivered" : giveUp ? "failed" : "pending",
      nextAttemptAt: delivered || giveUp ? null : new Date(now.getTime() + BACKOFF_MS[attempts - 1]),
      responseStatus: status,
      lastError: error,
      updatedAt: now,
    })
    .where(eq(webhookDeliveries.id, d.id))
    .returning()
    .get();
}

/** Deliver everything that's due. Called after each new event and by a timer. */
export async function deliverDue(db: Db, send: Sender = httpSender, now = new Date(), limit = 20): Promise<number> {
  const due = db
    .select()
    .from(webhookDeliveries)
    .where(and(eq(webhookDeliveries.status, "pending"), lte(webhookDeliveries.nextAttemptAt, now)))
    .limit(limit)
    .all();
  for (const d of due) await attempt(db, d, send, now);
  return due.length;
}

export function recentDeliveries(db: Db, storeId: string, limit = 10) {
  return db
    .select({
      id: webhookDeliveries.id,
      event: webhookDeliveries.event,
      status: webhookDeliveries.status,
      attempts: webhookDeliveries.attempts,
      responseStatus: webhookDeliveries.responseStatus,
      lastError: webhookDeliveries.lastError,
      createdAt: webhookDeliveries.createdAt,
    })
    .from(webhookDeliveries)
    .where(eq(webhookDeliveries.storeId, storeId))
    .orderBy(desc(webhookDeliveries.createdAt))
    .limit(limit)
    .all();
}

const g = globalThis as unknown as { __whTimer?: ReturnType<typeof setInterval> };

/** One retry timer per process (single-instance deployment; see README). */
export function startRetryTimer(getDb: () => Db) {
  if (g.__whTimer || process.env.NODE_ENV === "test") return;
  g.__whTimer = setInterval(() => {
    deliverDue(getDb()).catch((e) => console.error("[webhooks] retry sweep failed:", e));
  }, 60_000);
  g.__whTimer.unref?.();
}

/** Queue an order event; returns whether anything was queued (then call deliverDue, e.g. in `after()`). */
export function notifyOrder(db: Db, storeId: string, event: "order.created" | "order.updated", order: OrderRow): boolean {
  const store = db.select().from(stores).where(eq(stores.id, storeId)).get();
  return Boolean(store && enqueue(db, store, event, orderPayload(order)));
}

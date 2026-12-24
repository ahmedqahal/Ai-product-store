import "server-only";
import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { and, eq, lte } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import type { Currency, StoreBlueprint } from "@/lib/blueprint/schema";
import type { Db } from "@/lib/db/client";
import { adEvents, adTokens, stores, type AdEventRow, type AdPlatform, type OrderRow, type StoreRow } from "@/lib/db/schema";
import { seal, unseal } from "@/lib/integrations/crypto";
import { fromMinor } from "@/lib/money";
import { BACKOFF_MS, MAX_ATTEMPTS } from "./webhooks";

/**
 * Purchase events sent from the server to Meta, TikTok and Snap, beside the
 * browser pixel, because ad blockers and closed tabs lose part of the pixel's
 * orders. Both carry the order id, so the platform counts the order once.
 *
 * An event is queued only when the shopper's browser says pixels are allowed
 * (consent given, or the store doesn't ask), the store has that platform's
 * pixel ID, and the merchant saved a token for it. The phone number leaves
 * hashed; name, address and city are never sent. The stored payload is wiped
 * once the event is sent or given up.
 */
export const AD_PLATFORMS = ["meta", "tiktok", "snap"] as const satisfies readonly AdPlatform[];

const cookie = z.string().max(400).regex(/^[\w.\-%+=:]+$/);
/** What the browser adds to an order when pixels are allowed. All of it is optional and unverified. */
export const AdContext = z.object({
  page: z.url({ protocol: /^https?$/ }).max(500),
  fbp: cookie.nullish().catch(null),
  fbc: cookie.nullish().catch(null),
  ttp: cookie.nullish().catch(null),
  ttclid: cookie.nullish().catch(null),
  scid: cookie.nullish().catch(null),
  scClickId: cookie.nullish().catch(null),
});
export type AdContext = z.infer<typeof AdContext>;
type Browser = { ip: string; userAgent: string };

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
/** Drop empty values, so a missing cookie isn't sent as null. */
const tidy = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== ""));

/** The request body for one platform, without the token. */
export function adPayload(platform: AdPlatform, pixelId: string, order: OrderRow, ad: AdContext, b: Browser): Record<string, unknown> {
  const time = Math.floor(order.createdAt.getTime() / 1000);
  const value = fromMinor(order.total, order.currency as Currency);
  const digits = order.phone.replace(/\D/g, ""); // stored as +9665…
  const ip = isIP(b.ip) ? b.ip : null;
  const ua = b.userAgent.slice(0, 500);
  switch (platform) {
    case "meta":
      return {
        data: [
          {
            event_name: "Purchase",
            event_time: time,
            event_id: order.id,
            event_source_url: ad.page,
            action_source: "website",
            user_data: tidy({ ph: [sha256(digits)], client_ip_address: ip, client_user_agent: ua, fbp: ad.fbp, fbc: ad.fbc }),
            custom_data: { currency: order.currency, value, order_id: order.id },
          },
        ],
      };
    case "tiktok":
      return {
        event_source: "web",
        event_source_id: pixelId,
        data: [
          {
            event: "Purchase",
            event_time: time,
            event_id: order.id,
            user: tidy({ phone: sha256(`+${digits}`), ip, user_agent: ua, ttp: ad.ttp, ttclid: ad.ttclid }), // TikTok hashes the + too
            page: { url: ad.page },
            properties: { currency: order.currency, value, order_id: order.id },
          },
        ],
      };
    case "snap":
      return {
        data: [
          {
            event_name: "PURCHASE",
            event_time: time,
            event_id: order.id,
            event_source_url: ad.page,
            action_source: "WEB",
            user_data: tidy({ ph: [sha256(digits)], client_ip_address: ip, client_user_agent: ua, sc_cookie1: ad.scid, sc_click_id: ad.scClickId }),
            custom_data: { currency: order.currency, value, order_id: order.id },
          },
        ],
      };
  }
}

type AdRequest = { url: string; headers: Record<string, string>; body: string };

export function adRequest(platform: AdPlatform, pixelId: string, payload: Record<string, unknown>, token: string): AdRequest {
  const headers = { "content-type": "application/json" };
  const id = encodeURIComponent(pixelId);
  switch (platform) {
    case "meta":
      return { url: `https://graph.facebook.com/${process.env.META_GRAPH_VERSION || "v26.0"}/${id}/events`, headers, body: JSON.stringify({ ...payload, access_token: token }) };
    case "tiktok":
      return { url: "https://business-api.tiktok.com/open_api/v1.3/event/track/", headers: { ...headers, "access-token": token }, body: JSON.stringify(payload) };
    case "snap":
      // Snap takes the token in the address only, so never log this URL.
      return { url: `https://tr.snapchat.com/v3/${id}/events?access_token=${encodeURIComponent(token)}`, headers, body: JSON.stringify(payload) };
  }
}

export type AdSender = (r: AdRequest) => Promise<{ status: number; body: string }>;
const httpSender: AdSender = async (r) => {
  const res = await fetch(r.url, { method: "POST", redirect: "error", signal: AbortSignal.timeout(8000), headers: r.headers, body: r.body });
  return { status: res.status, body: (await res.text()).slice(0, 4000) };
};

/** Null = accepted. Otherwise a short reason to show the merchant. */
export function adError(platform: AdPlatform, status: number, body: string): string | null {
  let j: { code?: number; message?: string; error?: { message?: string }; reason?: string } = {};
  try {
    j = JSON.parse(body) ?? {};
  } catch {
    /* not JSON: go by the status */
  }
  const ok = status >= 200 && status < 300;
  // TikTok answers 200 with a non-zero code when it refuses.
  if (ok && (platform !== "tiktok" || j.code === 0)) return null;
  return `${status}: ${j.error?.message ?? j.message ?? j.reason ?? "refused"}`.slice(0, 200);
}

// ── Tokens: one per merchant and pixel, so an A/B copy of a store shares it ──

const tokenKey = (merchantId: string, platform: AdPlatform, pixelId: string) =>
  and(eq(adTokens.merchantId, merchantId), eq(adTokens.platform, platform), eq(adTokens.pixelId, pixelId));

export function saveAdToken(db: Db, merchantId: string, platform: AdPlatform, pixelId: string, token: string): void {
  const row = { merchantId, platform, pixelId, token: seal(token), lastOkAt: null, lastError: null, updatedAt: new Date() };
  db.insert(adTokens).values(row).onConflictDoUpdate({ target: [adTokens.merchantId, adTokens.platform, adTokens.pixelId], set: row }).run();
}

export function removeAdToken(db: Db, merchantId: string, platform: AdPlatform, pixelId: string): void {
  db.delete(adTokens).where(tokenKey(merchantId, platform, pixelId)).run();
}

/** Which platforms get server events for this store's pixels. Never includes a token. */
export function adStatus(db: Db, merchantId: string, bp: StoreBlueprint) {
  return AD_PLATFORMS.map((platform) => {
    const pixelId = bp.growth.pixels[platform];
    const row = pixelId ? db.select().from(adTokens).where(tokenKey(merchantId, platform, pixelId)).get() : undefined;
    return { platform, on: Boolean(row), lastOkAt: row?.lastOkAt?.toISOString() ?? null, lastError: row?.lastError ?? null };
  });
}

// ── Queue ───────────────────────────────────────────────────────────────────

/** Queue the order for every platform that is set up. Returns whether there is something to send. */
export function queueAdEvents(db: Db, order: OrderRow, ad: AdContext | null | undefined, b: Browser, now = new Date()): boolean {
  if (!ad) return false;
  const store: StoreRow | undefined = db.select().from(stores).where(eq(stores.id, order.storeId)).get();
  if (!store?.published) return false;
  const on = adStatus(db, store.merchantId, store.published).filter((s) => s.on);
  for (const { platform } of on) {
    const pixelId = store.published.growth.pixels[platform]!;
    db.insert(adEvents)
      .values({ id: `ad_${nanoid(16)}`, merchantId: store.merchantId, orderId: order.id, platform, pixelId, payload: adPayload(platform, pixelId, order, ad, b), nextAttemptAt: now })
      .onConflictDoNothing()
      .run();
  }
  return on.length > 0;
}

async function attempt(db: Db, e: AdEventRow, send: AdSender, now: Date): Promise<void> {
  const row = db.select().from(adTokens).where(tokenKey(e.merchantId, e.platform, e.pixelId)).get();
  const attempts = e.attempts + 1;
  // Claim this attempt first, so an overlapping pass skips it.
  const claimed = db
    .update(adEvents)
    .set({ attempts, nextAttemptAt: new Date(now.getTime() + (BACKOFF_MS[attempts - 1] ?? 0)) })
    .where(and(eq(adEvents.id, e.id), eq(adEvents.status, "pending"), eq(adEvents.attempts, e.attempts)))
    .run().changes;
  if (!claimed) return;
  const finish = (status: "sent" | "failed") => db.update(adEvents).set({ status, payload: null, nextAttemptAt: null }).where(eq(adEvents.id, e.id)).run();
  if (!row || !e.payload) return void finish("failed"); // the merchant removed the token

  let error: string | null;
  const token = unseal(row.token);
  if (!token) error = "token_unreadable";
  else {
    try {
      const res = await send(adRequest(e.platform, e.pixelId, e.payload, token));
      error = adError(e.platform, res.status, res.body);
    } catch (err) {
      error = err instanceof Error && err.name === "TimeoutError" ? "timeout" : "no_connection";
    }
    error = error?.replaceAll(token, "…") ?? null;
  }
  db.update(adTokens).set(error ? { lastError: error } : { lastOkAt: now, lastError: null }).where(tokenKey(e.merchantId, e.platform, e.pixelId)).run();
  if (!error) finish("sent");
  else if (attempts >= MAX_ATTEMPTS) finish("failed");
}

export async function sendDueAdEvents(db: Db, send: AdSender = httpSender, now = new Date()): Promise<number> {
  const due = db.select().from(adEvents).where(and(eq(adEvents.status, "pending"), lte(adEvents.nextAttemptAt, now))).limit(20).all();
  await Promise.all(due.map((e) => attempt(db, e, send, now)));
  return due.length;
}

const g = globalThis as unknown as { __adTimer?: ReturnType<typeof setInterval> };

/** One retry timer per process, like the webhooks one. */
export function startAdTimer(getDb: () => Db) {
  if (g.__adTimer || process.env.NODE_ENV === "test") return;
  g.__adTimer = setInterval(() => {
    sendDueAdEvents(getDb()).catch((e) => console.error("[ads] sweep failed:", e instanceof Error ? e.message : "error"));
  }, 60_000);
  g.__adTimer.unref?.();
}

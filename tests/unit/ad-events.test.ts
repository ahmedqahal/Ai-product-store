import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDb, type Db } from "@/lib/db/client";
import { adEvents, adTokens } from "@/lib/db/schema";
import { AdContext, adError, adPayload, adRequest, adStatus, queueAdEvents, removeAdToken, saveAdToken, sendDueAdEvents, type AdSender } from "@/lib/growth/ad-events";
import { BACKOFF_MS, MAX_ATTEMPTS } from "@/lib/growth/webhooks";
import { createCodOrder } from "@/lib/orders/service";
import { createStore, publishStore } from "@/lib/stores/repo";
import { blueprint } from "./fixtures";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const browser = { ip: "203.0.113.7", userAgent: "UA/1" };
const ads = AdContext.parse({ page: "https://shop.example.test/s/fan", fbp: "fb.1.1.2", ttclid: "TT1", scClickId: "SC1" });
const okSender: AdSender = async () => ({ status: 200, body: '{"code":0}' });

let db: Db;
let slug: string;
let n = 0;
const PIXELS = { meta: "1234567890", tiktok: "ABCDEFGHIJ1234567890", snap: "12345678-1234-1234-1234-123456789012" };

beforeEach(() => {
  db = createDb(":memory:");
  const bp = blueprint();
  bp.growth.pixels = { ...PIXELS };
  const s = createStore(db, bp, { merchantId: "M1" });
  publishStore(db, s.id);
  slug = s.slug;
});
const place = () => {
  const r = createCodOrder(db, { slug, tierId: "t1", customer: { name: "Sara Al-Harbi", phone: "0551234567", city: "Riyadh", address: "Al Narjis, street 12" } }, `key-ads-${n++}-0000`);
  if (r.kind !== "created") throw new Error(r.kind);
  return r.order;
};
const row = () => db.select().from(adEvents).get()!;

describe("payloads", () => {
  it("carries the order id and a hashed phone, and no name, raw phone or address", () => {
    const o = place();
    for (const p of ["meta", "tiktok", "snap"] as const) {
      const text = JSON.stringify(adPayload(p, PIXELS[p], o, ads, browser));
      expect(text).toContain(`"event_id":"${o.id}"`);
      expect(text).toContain(p === "tiktok" ? sha("+966551234567") : sha("966551234567"));
      expect(text).toContain('"value":149');
      expect(text).not.toMatch(/Sara|551234567"|Narjis|Riyadh|null/);
    }
    expect(adPayload("meta", PIXELS.meta, o, ads, { ...browser, ip: "local" })).not.toHaveProperty("data.0.user_data.client_ip_address");
  });

  it("keeps the token out of the address where the platform allows it", () => {
    expect(adRequest("meta", PIXELS.meta, {}, "SECRET").url).not.toContain("SECRET");
    expect(adRequest("tiktok", PIXELS.tiktok, {}, "SECRET")).toMatchObject({ headers: { "access-token": "SECRET" }, body: "{}" });
  });

  it("reads each platform's refusal, including TikTok's 200 with an error code", () => {
    expect(adError("tiktok", 200, '{"code":0}')).toBeNull();
    expect(adError("tiktok", 200, '{"code":40105,"message":"bad token"}')).toBe("200: bad token");
    expect(adError("meta", 400, '{"error":{"message":"Invalid OAuth"}}')).toBe("400: Invalid OAuth");
    expect(adError("snap", 502, "<html>")).toBe("502: refused");
  });
});

describe("queue", () => {
  it("sends only where a token is saved, once, then wipes the data", async () => {
    saveAdToken(db, "M1", "tiktok", PIXELS.tiktok, "tok-1234567890");
    expect(db.select().from(adTokens).get()!.token).not.toContain("tok-");
    const o = place();
    expect(queueAdEvents(db, o, ads, browser)).toBe(true);
    queueAdEvents(db, o, ads, browser);
    const send = vi.fn(okSender);
    await sendDueAdEvents(db, send, new Date());
    await sendDueAdEvents(db, send, new Date());
    expect(send).toHaveBeenCalledTimes(1);
    expect(db.select().from(adEvents).all()).toMatchObject([{ platform: "tiktok", status: "sent", payload: null }]);
    expect(adStatus(db, "M1", blueprint())).toMatchObject([{ on: false }, { on: false }, { on: false }]);
  });

  it("sends nothing without the shopper's permission, or with another merchant's token", () => {
    saveAdToken(db, "OTHER", "meta", PIXELS.meta, "tok-1234567890");
    expect(queueAdEvents(db, place(), ads, browser)).toBe(false);
    saveAdToken(db, "M1", "meta", PIXELS.meta, "tok-1234567890");
    expect(queueAdEvents(db, place(), null, browser)).toBe(false);
    expect(db.select().from(adEvents).all()).toEqual([]);
  });

  it("retries, shows the reason without the token, and gives up", async () => {
    saveAdToken(db, "M1", "meta", PIXELS.meta, "tok-1234567890");
    queueAdEvents(db, place(), ads, browser, new Date(0));
    let now = 0;
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      expect(row().status).toBe("pending");
      await sendDueAdEvents(db, async () => ({ status: 400, body: '{"error":{"message":"bad tok-1234567890"}}' }), new Date(now));
      now += BACKOFF_MS[i] ?? 0;
    }
    expect(row()).toMatchObject({ status: "failed", payload: null, attempts: MAX_ATTEMPTS });
    expect(db.select().from(adTokens).get()!.lastError).toBe("400: bad …");
  });

  it("drops waiting events when the merchant removes the token", async () => {
    saveAdToken(db, "M1", "meta", PIXELS.meta, "tok-1234567890");
    const o = place();
    queueAdEvents(db, o, ads, browser);
    removeAdToken(db, "M1", "meta", PIXELS.meta);
    const send = vi.fn(okSender);
    await sendDueAdEvents(db, send, new Date());
    expect(send).not.toHaveBeenCalled();
    expect(db.select().from(adEvents).where(eq(adEvents.orderId, o.id)).get()).toMatchObject({ status: "failed", payload: null });
  });
});

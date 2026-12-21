import { describe, expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { createDb } from "@/lib/db/client";
import { stores } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { armFor, normalCdf, readout } from "@/lib/growth/ab";
import { abResults, funnel, recordEvent } from "@/lib/growth/funnel";
import { resolveStorefront, verifyAttribution } from "@/lib/growth/storefront";
import { safeText, toCsv, toXlsx } from "@/lib/growth/export";
import { attempt, BACKOFF_MS, deliverDue, enqueue, MAX_ATTEMPTS, sign } from "@/lib/growth/webhooks";
import { addDomain, normalizeDomain, setSubdomain, storeForHost, verifyDomain } from "@/lib/growth/domains";
import { isStoreHost } from "@/lib/growth/hosts";
import { createCodOrder } from "@/lib/orders/service";
import { cloneStore, createStore, publishStore, updateDraft } from "@/lib/stores/repo";
import { StoreBlueprint } from "@/lib/blueprint/schema";
import { blueprint } from "./fixtures";

type Db = ReturnType<typeof createDb>;
const customer = { name: "Sara Al-Harbi", phone: "0551234567", city: "Riyadh", address: "Al Narjis district, street 12" };
const vid = (i: number) => `visitor_${String(i).padStart(10, "0")}`;

function abSetup(db: Db, split = 50) {
  const a = createStore(db, blueprint(), { merchantId: "M" });
  const b = cloneStore(db, a, "M");
  publishStore(db, b.id);
  const draft = StoreBlueprint.parse({ ...a.draft, growth: { ...a.draft.growth, abTest: { enabled: true, variantStoreId: b.id, splitPct: split } } });
  updateDraft(db, a.id, draft);
  publishStore(db, a.id);
  const get = (id: string) => db.select().from(stores).where(eq(stores.id, id)).get()!;
  return { a: get(a.id), b: get(b.id) };
}

describe("A/B assignment", () => {
  it("is stable per visitor and close to the split", () => {
    expect(armFor(vid(1), "st_x", 50)).toBe(armFor(vid(1), "st_x", 50));
    let b = 0;
    for (let i = 0; i < 4000; i++) if (armFor(vid(i), "st_x", 30) === "b") b++;
    expect(b / 4000).toBeGreaterThan(0.27);
    expect(b / 4000).toBeLessThan(0.33);
  });

  it("reads out a two-proportion z-test", () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 3);
    const small = readout({ visitors: 20, orders: 1, revenue: 0 }, { visitors: 20, orders: 3, revenue: 0 });
    expect(small.verdict).toBe("collecting");
    // 5% vs 8% on 2000 visitors each: z ≈ 3.8, clearly significant.
    const big = readout({ visitors: 2000, orders: 100, revenue: 0 }, { visitors: 2000, orders: 160, revenue: 0 });
    expect(big.verdict).toBe("b_wins");
    expect(big.pValue!).toBeLessThan(0.001);
    expect(big.lift).toBeCloseTo(0.6, 5);
    const flat = readout({ visitors: 500, orders: 25, revenue: 0 }, { visitors: 500, orders: 27, revenue: 0 });
    expect(flat.verdict).toBe("no_difference_yet");
  });
});

describe("storefront A/B and attribution", () => {
  it("sends each visitor to their arm and only same-merchant, published variants", () => {
    const db = createDb(":memory:");
    const { a, b } = abSetup(db);
    let sawA = false, sawB = false;
    for (let i = 0; i < 40; i++) {
      const r = resolveStorefront(db, a, vid(i));
      expect(r.store.id).toBe(r.attribution.abArm === "b" ? b.id : a.id);
      sawA ||= r.attribution.abArm === "a";
      sawB ||= r.attribution.abArm === "b";
    }
    expect(sawA && sawB).toBe(true);
    // Without a visitor id there is no test: everyone sees A.
    expect(resolveStorefront(db, a, undefined).store.id).toBe(a.id);
    // A variant owned by someone else is ignored.
    db.update(stores).set({ merchantId: "OTHER" }).where(eq(stores.id, b.id)).run();
    expect(resolveStorefront(db, a, vid(1)).attribution.abTestId).toBeUndefined();
  });

  it("can't be spoofed into the other arm", () => {
    const db = createDb(":memory:");
    const { a, b } = abSetup(db);
    const v = Array.from({ length: 50 }, (_, i) => vid(i)).find((x) => armFor(x, a.id, 50) === "a")!;
    expect(verifyAttribution(db, a, { visitorId: v, abTestId: a.id })).toMatchObject({ abTestId: a.id, abArm: "a" });
    // Claiming to be in B while on B's page with an A-arm visitor id: dropped.
    expect(verifyAttribution(db, b, { visitorId: v, abTestId: a.id })).toMatchObject({ abTestId: null, abArm: null });
    expect(verifyAttribution(db, a, { visitorId: "bad id!", utmSource: "<script>" })).toMatchObject({ visitorId: null, utmSource: null });
  });

  it("funnel counts unique visitors per step and attributes orders to arms", () => {
    const db = createDb(":memory:");
    const { a, b } = abSetup(db);
    const visitors = Array.from({ length: 30 }, (_, i) => vid(i));
    for (const v of visitors) {
      const { store, attribution } = resolveStorefront(db, a, v);
      expect(recordEvent(db, store.id, "view", { ...attribution, visitorId: v })).toBe(true);
      expect(recordEvent(db, store.id, "view", { ...attribution, visitorId: v })).toBe(false); // deduped
    }
    const first = visitors[0];
    const shown = resolveStorefront(db, a, first);
    recordEvent(db, shown.store.id, "cta", { ...shown.attribution, visitorId: first });
    const res = createCodOrder(db, { slug: shown.store.slug, tierId: "t1", customer, attribution: { visitorId: first, abTestId: a.id, utmSource: "TikTok" } }, "key-growth-0001");
    expect(res.kind).toBe("created");
    if (res.kind !== "created") return;
    expect(res.order).toMatchObject({ abTestId: a.id, abArm: shown.attribution.abArm, utmSource: "tiktok" });

    const f = funnel(db, shown.store.id, 30);
    expect(f.steps.cta).toBe(1);
    expect(f.steps.order).toBe(1);
    expect(f.revenue).toBe(res.order.total);
    const ab = abResults(db, a.id, [a.id, b.id]);
    expect(ab.a.visitors + ab.b.visitors).toBe(30);
    expect(ab[shown.attribution.abArm!].orders).toBe(1);
  });
});

describe("export", () => {
  it("neutralises spreadsheet formulas and keeps Arabic", () => {
    expect(safeText("=HYPERLINK(\"x\")")).toBe("'=HYPERLINK(\"x\")");
    expect(safeText("+966")).toBe("'+966");
    expect(safeText("سارة")).toBe("سارة");
    const csv = toCsv(["name", "total"], [["=cmd|' /C calc'!A0", 149.5], ['a "quote", here', null]]);
    expect(csv.startsWith("\ufeff")).toBe(true);
    expect(csv).toContain(`'=cmd|' /C calc'!A0,149.5`);
    expect(csv).toContain(`"a ""quote"", here",`);
  });

  it("writes a real xlsx (zip with workbook and sheet)", () => {
    const files = unzipSync(toXlsx(["name", "total"], [["سارة <b>", 149.5]]));
    expect(Object.keys(files)).toEqual(expect.arrayContaining(["[Content_Types].xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml", "xl/styles.xml"]));
    const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
    expect(sheet).toContain("سارة &lt;b&gt;");
    expect(sheet).toContain("<v>149.5</v>");
    expect(sheet).not.toContain("<f>");
  });
});

describe("webhooks", () => {
  it("signs, delivers, and backs off then gives up", async () => {
    const db = createDb(":memory:");
    const s = createStore(db, StoreBlueprint.parse({ ...blueprint(), growth: { outboundWebhookUrl: "https://hooks.example.com/x" } }), { merchantId: "M" });
    const id = enqueue(db, s, "test.ping", { hello: 1 })!;
    expect(id).toMatch(/^wh_/);
    const secret = db.select().from(stores).where(eq(stores.id, s.id)).get()!.webhookSecret!;
    const seen: { headers: Record<string, string>; body: string }[] = [];
    const ok = async (_u: string, init: { headers: Record<string, string>; body: string }) => (seen.push(init), { status: 204 });
    expect(await deliverDue(db, ok)).toBe(1);
    const h = seen[0].headers;
    expect(h["x-op-webhook-signature"]).toBe(sign(secret, Number(h["x-op-webhook-timestamp"]), seen[0].body));
    expect(JSON.parse(seen[0].body)).toMatchObject({ id, event: "test.ping", data: { hello: 1 } });

    const id2 = enqueue(db, s, "test.ping", {})!;
    const row = (await import("@/lib/db/schema")).webhookDeliveries;
    const fail = async () => ({ status: 500 });
    const t0 = new Date("2026-12-21T00:00:00Z");
    let d = db.select().from(row).where(eq(row.id, id2)).get()!;
    for (let i = 0; i < MAX_ATTEMPTS; i++) d = await attempt(db, d, fail, t0);
    expect(d).toMatchObject({ status: "failed", attempts: MAX_ATTEMPTS, responseStatus: 500, nextAttemptAt: null });
    expect(BACKOFF_MS[0]).toBe(60_000);
  });

  it("does nothing without a URL", () => {
    const db = createDb(":memory:");
    const s = createStore(db, blueprint(), { merchantId: "M" });
    expect(enqueue(db, s, "order.created", {})).toBeNull();
  });
});

describe("domains", () => {
  it("normalises and rejects junk", () => {
    expect(normalizeDomain("HTTPS://Shop.Example.com/path")).toBe("shop.example.com");
    expect(normalizeDomain("localhost")).toBeNull();
    expect(normalizeDomain("exa mple.com")).toBeNull();
  });

  it("serves a custom domain only after the TXT proof is found", async () => {
    const db = createDb(":memory:");
    const s = createStore(db, blueprint(), { merchantId: "M" });
    publishStore(db, s.id);
    const added = addDomain(db, s.id, "shop.example.com");
    if ("error" in added) throw new Error(added.error);
    expect(storeForHost(db, "shop.example.com")).toBeNull();
    const none = await verifyDomain(db, s.id, "shop.example.com", async () => [["something-else"]]);
    expect(none.domain?.verifiedAt).toBeNull();
    const yes = await verifyDomain(db, s.id, "shop.example.com", async (name) => (name === "_oneproduct-verify.shop.example.com" ? [[added.token]] : []));
    expect(yes.domain?.verifiedAt).toBeInstanceOf(Date);
    expect(storeForHost(db, "Shop.Example.com:443")?.id).toBe(s.id);
    // Another store can't claim it.
    const t = createStore(db, blueprint(), { merchantId: "N" });
    expect(addDomain(db, t.id, "shop.example.com")).toEqual({ error: "taken" });
  });

  it("subdomains are unique and validated", () => {
    process.env.STORE_ROOT_DOMAIN = "stores.example.com";
    const db = createDb(":memory:");
    const s = createStore(db, blueprint(), { merchantId: "M" });
    const t = createStore(db, blueprint(), { merchantId: "N" });
    publishStore(db, s.id);
    expect(setSubdomain(db, s.id, "my-shop")).toEqual({ ok: true });
    expect(setSubdomain(db, t.id, "my-shop")).toEqual({ error: "taken" });
    expect(setSubdomain(db, t.id, "admin")).toEqual({ error: "invalid" });
    expect(setSubdomain(db, t.id, "-bad")).toEqual({ error: "invalid" });
    expect(storeForHost(db, "my-shop.stores.example.com")?.id).toBe(s.id);
    delete process.env.STORE_ROOT_DOMAIN;
  });

  it("the proxy never treats the app host, IPs or localhost as a store", () => {
    const env = { BETTER_AUTH_URL: "https://app.example.com" };
    expect(isStoreHost("app.example.com", env)).toBe(false);
    expect(isStoreHost("localhost:3000", env)).toBe(false);
    expect(isStoreHost("10.0.0.5", env)).toBe(false);
    expect(isStoreHost("healthcheck.railway.app", env)).toBe(false);
    expect(isStoreHost("shop.example.org", env)).toBe(true);
    expect(isStoreHost("shop.example.org", {})).toBe(false); // nothing configured: never guess
  });
});

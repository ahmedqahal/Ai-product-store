import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createDb } from "@/lib/db/client";
import { integrations, orders, stores, type OrderRow, type PlatformLink } from "@/lib/db/schema";
import { seal, unseal } from "@/lib/integrations/crypto";
import { checkState, newState } from "@/lib/integrations/oauth-state";
import { mapShopifyProduct, normalizeShop, verifyShopifyQuery, verifyShopifyWebhook } from "@/lib/integrations/shopify";
import { mapSallaProduct } from "@/lib/integrations/salla";
import { mapZidProduct } from "@/lib/integrations/zid";
import { stripHtml } from "@/lib/integrations/types";
import { buildPushOrder, syncOrder } from "@/lib/integrations/sync";
import { linkFor } from "@/lib/integrations/import";
import { credentialsFor, saveConnection, updateSettings } from "@/lib/integrations/repo";
import { getAdapter } from "@/lib/integrations";
import { createCodOrder } from "@/lib/orders/service";
import { createStore, publishStore } from "@/lib/stores/repo";
import { splitE164 } from "@/lib/orders/phone";
import { blueprint } from "./fixtures";

type Db = ReturnType<typeof createDb>;
const customer = { name: "Sara Al-Harbi", phone: "0551234567", city: "Riyadh", address: "Al Narjis district, street 12" };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("token sealing and OAuth state", () => {
  it("round-trips a token and rejects tampering", () => {
    const s = seal("shpat_secret");
    expect(s).not.toContain("shpat_secret");
    expect(unseal(s)).toBe("shpat_secret");
    const parts = s.split(".");
    parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith("A") ? "B" : "A") + parts[3].slice(-1);
    expect(unseal(parts.join("."))).toBeNull();
    expect(unseal("plain-token")).toBeNull();
  });

  it("binds state to platform, merchant, nonce and time", () => {
    const { nonce, cookie } = newState("salla", "M1", undefined, 1_000);
    expect(checkState(cookie, { platform: "salla", merchantId: "M1", state: nonce }, 2_000)).toEqual({ ok: true, shop: undefined });
    expect(checkState(cookie, { platform: "zid", merchantId: "M1", state: nonce }, 2_000)).toMatchObject({ ok: false, error: "state_platform" });
    expect(checkState(cookie, { platform: "salla", merchantId: "M2", state: nonce }, 2_000)).toMatchObject({ ok: false, error: "state_merchant" });
    expect(checkState(cookie, { platform: "salla", merchantId: "M1", state: "other" }, 2_000)).toMatchObject({ ok: false, error: "state_mismatch" });
    expect(checkState(cookie, { platform: "salla", merchantId: "M1", state: nonce }, 1_000 + 11 * 60_000)).toMatchObject({ error: "state_expired" });
    const forged = Buffer.from(JSON.stringify({ p: "salla", m: "M2", n: nonce, exp: 9e15 })).toString("base64url") + "." + cookie.split(".")[1];
    expect(checkState(forged, { platform: "salla", merchantId: "M2", state: nonce }, 2_000)).toMatchObject({ error: "state_missing" });
  });
});

describe("Shopify checks", () => {
  it("accepts only *.myshopify.com shops", () => {
    expect(normalizeShop("My-Store")).toBe("my-store.myshopify.com");
    expect(normalizeShop("https://my-store.myshopify.com/admin")).toBe("my-store.myshopify.com");
    expect(normalizeShop("evil.com")).toBeNull();
    expect(normalizeShop("x.myshopify.com.evil.com")).toBeNull();
    expect(normalizeShop("-bad.myshopify.com")).toBeNull();
  });

  it("verifies the callback HMAC and webhook signature", () => {
    const secret = "hush";
    const q = new URLSearchParams({ code: "abc", shop: "s.myshopify.com", state: "n1", timestamp: "1700000000" });
    const msg = "code=abc&shop=s.myshopify.com&state=n1&timestamp=1700000000";
    q.set("hmac", createHmac("sha256", secret).update(msg).digest("hex"));
    expect(verifyShopifyQuery(q, secret)).toBe(true);
    q.set("code", "abd");
    expect(verifyShopifyQuery(q, secret)).toBe(false);
    const body = '{"id":1}';
    const sig = createHmac("sha256", secret).update(body).digest("base64");
    expect(verifyShopifyWebhook(body, sig, secret)).toBe(true);
    expect(verifyShopifyWebhook(body + " ", sig, secret)).toBe(false);
    expect(verifyShopifyWebhook(body, null, secret)).toBe(false);
  });
});

describe("product mapping", () => {
  it("maps Shopify, hiding the single Default Title variant", () => {
    const p = mapShopifyProduct(
      {
        id: "gid://shopify/Product/1",
        title: "Fan",
        description: "Cool",
        media: { nodes: [{ image: { url: "https://cdn.shopify.com/a.jpg" } }, {}] },
        variants: { nodes: [{ id: "gid://shopify/ProductVariant/9", title: "Default Title", sku: "F1", price: "99.00", compareAtPrice: "129.00" }] },
      },
      "SAR",
    );
    expect(p).toMatchObject({ price: 99, compareAtPrice: 129, images: ["https://cdn.shopify.com/a.jpg"], variants: [{ title: "", sku: "F1" }] });
  });

  it("maps Salla sale prices and option names", () => {
    const p = mapSallaProduct({
      id: 7,
      name: "عود",
      description: "<p>عطر&nbsp;فاخر</p><script>x()</script>",
      price: { amount: 200, currency: "SAR" },
      sale_price: { amount: 150, currency: "SAR" },
      images: [{ url: "https://cdn.salla.sa/1.jpg", type: "image" }, { url: "https://v", type: "video" }],
      options: [{ id: 1, name: "Size", values: [{ id: 11, name: "50ml" }, { id: 12, name: "100ml" }] }],
      skus: [
        { id: 101, sku: "O-50", related_option_values: [11] },
        { id: 102, sku: "O-100", related_option_values: [12] },
      ],
    });
    expect(p).toMatchObject({ price: 150, compareAtPrice: 200, description: "عطر فاخر", images: ["https://cdn.salla.sa/1.jpg"] });
    expect(p.variants.map((v) => v.title)).toEqual(["50ml", "100ml"]);
  });

  it("maps Zid names and a product without variants", () => {
    const p = mapZidProduct({ id: "z1", name: { ar: "سيروم", en: "Serum" }, sku: "S1", price: "80", currency: "SAR", images: [{ image: { full_size: "https://z/1.jpg" } }] });
    expect(p).toMatchObject({ title: "سيروم", price: 80, variants: [{ id: "z1", sku: "S1", title: "" }] });
    expect(stripHtml("a<br>b &amp; c")).toBe("a\nb & c");
  });
});

function orderRow(over: Partial<OrderRow>): OrderRow {
  return {
    id: "ORD-1", storeId: "st", status: "confirmed", paymentMethod: "cod", paymentStatus: "unpaid",
    customerName: "Sara Ahmed", phone: "+966551234567", phoneCountry: "SA", city: "Riyadh", address: "Street 1", nationalAddress: null, variantLabel: null,
    trackingNumber: null, shippedAt: null, deliveredAt: null, returnedAt: null, alertStatus: "none", alertAttempts: 0,
    tierId: null, variantId: null, qty: 1, currency: "SAR", unitPrice: 10000, subtotal: 10000, discount: 0, shipping: 2500,
    bump: 0, bumpLabel: null, offer: null, isGift: false, giftNote: null, upsellQty: 0, total: 12500, flags: [], locale: "ar",
    visitorId: null, abTestId: null, abArm: null, utmSource: null, utmCampaign: null,
    syncStatus: "none", externalOrderId: null, syncError: null, syncAttempts: 0,
    riskScore: 0, riskLevel: "low", confirmationStatus: "confirmed", createdAt: new Date(), updatedAt: new Date(),
    ...over,
  };
}

describe("order lines", () => {
  const link: PlatformLink = {
    integrationId: "int_1",
    productId: "P",
    productTitle: "Fan",
    variantMap: { _default: { id: "V1", sku: "S1" }, v2: { id: "V2", sku: "S2" } },
    tierMap: { t3: { id: "PACK3", sku: "S1x3", title: "Pack of 3" } },
    syncOrders: true,
  };
  const bp = blueprint();
  const goods = (o: ReturnType<typeof buildPushOrder>) =>
    o.ok ? Math.round(o.order.lines.filter((l) => !l.custom).reduce((s, l) => s + l.unitPrice * l.qty * 100, 0)) : NaN;

  it("sends variant × qty at the price the shopper agreed to", () => {
    const o = buildPushOrder(orderRow({ variantId: "v2", qty: 3, subtotal: 30000, discount: 0, total: 32500 }), bp, link);
    expect(o.ok && o.order.lines).toEqual([expect.objectContaining({ variant: { id: "V2", sku: "S2" }, qty: 3, unitPrice: 100 })]);
    expect(o.ok && o.order.shipping).toBe(25);
  });

  it("uses a mapped bundle variant as one line, and the upsell as a second line", () => {
    const o = buildPushOrder(orderRow({ tierId: "t3", qty: 4, upsellQty: 1, subtotal: 40000, discount: 7000 }), bp, link);
    expect(o.ok && o.order.lines.map((l) => [l.variant.id, l.qty])).toEqual([["PACK3", 1], ["V1", 1]]);
    expect(goods(o)).toBe(33000);
  });

  it("keeps cents exact when a total doesn't divide evenly, and adds the add-on as a custom line", () => {
    const o = buildPushOrder(orderRow({ qty: 3, subtotal: 30000, discount: 1, upsellQty: 1, bump: 1500, bumpLabel: "Gift wrap" }), bp, link);
    expect(goods(o)).toBe(29999);
    // Every price is whole cents (a platform would round 99.995 and lose money).
    expect(o.ok && o.order.lines.every((l) => Number.isInteger(Math.round(l.unitPrice * 1e6) / 1e4))).toBe(true);
    expect(o.ok && o.order.lines.map((l) => [l.qty, l.unitPrice])).toEqual([[1, 99.99], [1, 100], [1, 100], [1, 15]]);
    expect(o.ok && o.order.lines.at(-1)).toMatchObject({ custom: true, title: "Gift wrap", unitPrice: 15 });
    expect(o.ok && o.order.note).toContain("Collect cash on delivery");
  });

  it("refuses an order with nothing mapped", () => {
    expect(buildPushOrder(orderRow({}), bp, { ...link, variantMap: {}, tierMap: {} })).toEqual({ ok: false, error: "unmapped_variant" });
  });

  it("builds a default mapping for imported variants", () => {
    const { variants, link: l } = linkFor({ id: "int_1" }, {
      id: "P", title: "Bottle", description: "", price: 79, currency: "SAR", images: [],
      variants: [{ id: "A", title: "Black", sku: "B" }, { id: "B", title: "Sand", sku: "S" }],
    });
    expect(variants).toEqual([{ id: "v1", label: "Black" }, { id: "v2", label: "Sand" }]);
    expect(l.variantMap).toEqual({ _default: { id: "A", sku: "B", title: "Black" }, v1: { id: "A", sku: "B", title: "Black" }, v2: { id: "B", sku: "S", title: "Sand" } });
    expect(splitE164("+966551234567")).toEqual({ cc: "966", nsn: "551234567" });
  });
});

function linkedStore(db: Db, platform: "shopify" | "salla" | "zid") {
  const integ = saveConnection(db, "M", platform, "sandbox", { accessToken: "t", shop: `sandbox-${platform}`, shopName: "S" });
  const s = createStore(db, blueprint(), { merchantId: "M" });
  publishStore(db, s.id);
  const link: PlatformLink = { integrationId: integ.id, productId: "sbx-oud", productTitle: "Oud", variantMap: { _default: { id: "sbx-oud-100", sku: "OUD-100" } }, tierMap: {}, syncOrders: true };
  db.update(stores).set({ platformLink: link }).where(eq(stores.id, s.id)).run();
  const out = createCodOrder(db, { slug: s.slug, customer }, `k-${platform}`);
  if (out.kind !== "created") throw new Error(out.kind);
  return { integ, order: out.order };
}

describe("order sync (sandbox)", () => {
  it("syncs once and stays synced", async () => {
    const db = createDb(":memory:");
    const { order } = linkedStore(db, "shopify");
    expect(await syncOrder(db, order.id)).toBe("synced");
    const row = db.select().from(orders).where(eq(orders.id, order.id)).get()!;
    expect(row).toMatchObject({ syncStatus: "synced", externalOrderId: `SANDBOX-${order.id}`, syncAttempts: 1 });
    expect(await syncOrder(db, order.id)).toBe("synced");
    expect(db.select().from(orders).where(eq(orders.id, order.id)).get()!.syncAttempts).toBe(1);
  });

  it("asks for Salla's ids before syncing, then syncs", async () => {
    const db = createDb(":memory:");
    const { integ, order } = linkedStore(db, "salla");
    expect(await syncOrder(db, order.id)).toBe("needs_setup");
    expect(db.select().from(orders).where(eq(orders.id, order.id)).get()!.syncError).toBe("salla_needs_courier_and_country");
    updateSettings(db, integ.id, { sallaCourierId: "1", sallaCountryId: "1" });
    expect(await syncOrder(db, order.id)).toBe("synced");
  });

  it("marks orders when the connection is gone", async () => {
    const db = createDb(":memory:");
    const { integ, order } = linkedStore(db, "zid");
    db.delete(integrations).where(eq(integrations.id, integ.id)).run();
    expect(await syncOrder(db, order.id)).toBe("needs_setup");
  });
});

describe("token refresh", () => {
  it("refreshes an expiring Salla token once, even when two calls race", async () => {
    vi.stubEnv("SALLA_CLIENT_ID", "cid");
    vi.stubEnv("SALLA_CLIENT_SECRET", "csecret");
    const db = createDb(":memory:");
    const row = saveConnection(db, "M", "salla", "live", {
      accessToken: "old", refreshToken: "r1", shop: "123", shopName: "S", expiresAt: new Date(Date.now() + 60_000),
    });
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      expect(String(init.body)).toContain("refresh_token=r1");
      await new Promise((r) => setTimeout(r, 20));
      return new Response(JSON.stringify({ access_token: "new", refresh_token: "r2", expires: Math.floor(Date.now() / 1000) + 14 * 86400 }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const [a, b] = await Promise.all([credentialsFor(db, row), credentialsFor(db, row)]);
    expect(a.accessToken).toBe("new");
    expect(b.accessToken).toBe("new");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const saved = db.select().from(integrations).where(eq(integrations.id, row.id)).get()!;
    expect(unseal(saved.refreshToken)).toBe("r2");
    expect(saved.accessToken).not.toContain("new");
  });

  it("uses the sandbox when the server has no app keys", () => {
    expect(getAdapter("shopify").mode).toBe("sandbox");
    vi.stubEnv("SHOPIFY_CLIENT_ID", "x");
    vi.stubEnv("SHOPIFY_CLIENT_SECRET", "y");
    expect(getAdapter("shopify").mode).toBe("live");
    expect(getAdapter("shopify", "sandbox").mode).toBe("sandbox");
  });
});

describe("rate limit helper", () => {
  it("returns a 429 with retry-after once the limit is passed", async () => {
    const { limited } = await import("@/lib/guard/rate-limit");
    const id = `t-${Math.random()}`;
    for (let i = 0; i < 20; i++) expect(limited("callback", id)).toBeNull();
    const res = limited("callback", id)!;
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});

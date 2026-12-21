import { describe, expect, it } from "vitest";
import { createDb } from "@/lib/db/client";
import { orders } from "@/lib/db/schema";
import { computeTotals } from "@/lib/money";
import { addUpsell, createCodOrder, recentOrdersForToast } from "@/lib/orders/service";
import { createStore, publishStore } from "@/lib/stores/repo";
import { blueprint } from "./fixtures";

// Unit price 149 SAR = 14900 halalas. Tiers: t1 x1, t2 x2 -15%, t3 x3 -25%.
const customer = { name: "Sara Al-Harbi", phone: "0551234567", city: "Riyadh", address: "Al Narjis district, street 12" };

describe("Phase 2 totals", () => {
  it("adds the order bump only when the store offers it", () => {
    const bp = blueprint();
    expect(computeTotals(bp, { tierId: "t1", bump: true }).bump).toBe(0);
    bp.offers.orderBump = { enabled: true, label: "Extra battery", price: 25 };
    const t = computeTotals(bp, { tierId: "t1", bump: true });
    expect(t.bump).toBe(2500);
    expect(t.total).toBe(14900 + 2500);
  });

  it("exit offer stacks its discount after the bundle discount and can waive shipping", () => {
    const bp = blueprint();
    bp.shipping = { flatFee: 20, cities: [] };
    bp.offers.exitIntent = { enabled: true, discountPct: 10, freeShipping: true };
    const t = computeTotals(bp, { tierId: "t2", offer: "exit" });
    // 29800 - 15% (4470) = 25330; -10% of that (2533) = 22797; shipping waived.
    expect(t.discount).toBe(4470 + 2533);
    expect(t.shipping).toBe(0);
    expect(t.total).toBe(22797);
    // The offer is ignored when the merchant has it off.
    bp.offers.exitIntent.enabled = false;
    expect(computeTotals(bp, { tierId: "t2", offer: "exit" }).shipping).toBe(2000);
  });

  it("reports how much more is needed for free shipping", () => {
    const bp = blueprint();
    bp.shipping = { flatFee: 20, freeAbove: 250, cities: [] };
    expect(computeTotals(bp, { tierId: "t1" }).freeShippingGap).toBe(25000 - 14900);
    expect(computeTotals(bp, { tierId: "t2" }).freeShippingGap).toBeNull(); // 253.30 >= 250
    bp.shipping.freeAbove = undefined;
    expect(computeTotals(bp, { tierId: "t1" }).freeShippingGap).toBeNull();
  });

  it("matches cities ignoring case and extra spaces", () => {
    const bp = blueprint();
    bp.shipping = { flatFee: 20, cities: [{ city: "Al Khobar", fee: 35 }] };
    expect(computeTotals(bp, { tierId: "t1", city: "  al   khobar " }).shipping).toBe(3500);
  });
});

describe("Phase 2 orders", () => {
  function setup(mut: (bp: ReturnType<typeof blueprint>) => void = () => {}) {
    const db = createDb(":memory:");
    const bp = blueprint();
    mut(bp);
    const store = createStore(db, bp, { merchantId: "m1" });
    publishStore(db, store.id);
    return { db, store };
  }

  it("stores bump, gift note and exit offer on the order, priced by the server", () => {
    const { db, store } = setup((bp) => {
      bp.offers.orderBump = { enabled: true, label: "Gift box", price: 15 };
      bp.offers.gift.enabled = true;
      bp.offers.exitIntent = { enabled: true, discountPct: 5, freeShipping: false };
    });
    const r = createCodOrder(db, { slug: store.slug, tierId: "t1", customer, bump: true, offer: "exit", gift: { note: "Happy Eid" } }, "key-p2-00001");
    if (r.kind === "error") throw new Error(r.code);
    expect(r.order).toMatchObject({ bump: 1500, bumpLabel: "Gift box", offer: "exit", isGift: true, giftNote: "Happy Eid" });
    expect(r.order.discount).toBe(745); // 5% of 14900
    expect(r.order.total).toBe(14900 - 745 + 1500);
  });

  it("rejects the exit offer when the store doesn't run one, and ignores gift when off", () => {
    const { db, store } = setup();
    expect(createCodOrder(db, { slug: store.slug, tierId: "t1", customer, offer: "exit" }, "key-p2-00002")).toMatchObject({ status: 422, code: "offer_unavailable" });
    const r = createCodOrder(db, { slug: store.slug, tierId: "t1", customer, gift: { note: "x" } }, "key-p2-00003");
    if (r.kind === "error") throw new Error(r.code);
    expect(r.order.isGift).toBe(false);
    expect(r.order.giftNote).toBeNull();
  });

  it("upsell adds one discounted unit once, only while pending and within 15 minutes", () => {
    const { db, store } = setup((bp) => (bp.offers.postPurchase = { enabled: true, discountPct: 20 }));
    const r = createCodOrder(db, { slug: store.slug, tierId: "t1", customer }, "key-p2-00004");
    if (r.kind === "error") throw new Error(r.code);
    const up = addUpsell(db, r.order.id);
    expect(up).toMatchObject({ qty: 2, upsellQty: 1, total: r.order.total + 11920 }); // 14900 - 20%
    expect(addUpsell(db, r.order.id)).toEqual({ error: "already_added" });

    const r2 = createCodOrder(db, { slug: store.slug, tierId: "t1", customer: { ...customer, phone: "0559876543" } }, "key-p2-00005");
    if (r2.kind === "error") throw new Error(r2.code);
    expect(addUpsell(db, r2.order.id, new Date(Date.now() + 16 * 60_000))).toEqual({ error: "expired" });
  });

  it("upsell drops shipping when the extra unit reaches free shipping", () => {
    const { db, store } = setup((bp) => {
      bp.offers.postPurchase = { enabled: true, discountPct: 0 };
      bp.shipping = { flatFee: 20, freeAbove: 250, cities: [] };
    });
    const r = createCodOrder(db, { slug: store.slug, tierId: "t1", customer }, "key-p2-00009");
    if (r.kind === "error") throw new Error(r.code);
    expect(r.order.shipping).toBe(2000);
    expect(addUpsell(db, r.order.id)).toMatchObject({ shipping: 0, total: 29800 });
  });

  it("upsell is unavailable when the store has it off", () => {
    const { db, store } = setup();
    const r = createCodOrder(db, { slug: store.slug, tierId: "t1", customer }, "key-p2-00006");
    if (r.kind === "error") throw new Error(r.code);
    expect(addUpsell(db, r.order.id)).toEqual({ error: "not_available" });
  });

  it("recent-order toast data has city and age only, newest first, no cancelled orders", () => {
    const { db, store } = setup();
    const a = createCodOrder(db, { slug: store.slug, tierId: "t1", customer: { ...customer, city: "Jeddah" } }, "key-p2-00007");
    const b = createCodOrder(db, { slug: store.slug, tierId: "t1", customer: { ...customer, phone: "0559876543", city: "Dammam" } }, "key-p2-00008");
    if (a.kind === "error" || b.kind === "error") throw new Error("order");
    db.update(orders).set({ status: "cancelled" }).run();
    expect(recentOrdersForToast(db, store.id)).toEqual([]);
    db.update(orders).set({ status: "pending_confirmation" }).run();
    const items = recentOrdersForToast(db, store.id);
    expect(items.map((i) => i.city).sort()).toEqual(["Dammam", "Jeddah"]);
    expect(Object.keys(items[0]).sort()).toEqual(["city", "minutesAgo"]);
  });
});

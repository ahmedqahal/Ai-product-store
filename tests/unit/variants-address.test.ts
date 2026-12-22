import { beforeEach, describe, expect, it } from "vitest";
import { nextVariantId } from "@/lib/blueprint/variants";
import type { StoreBlueprint } from "@/lib/blueprint/schema";
import { createDb, type Db } from "@/lib/db/client";
import type { PlatformLink } from "@/lib/db/schema";
import { linkFor } from "@/lib/integrations/import";
import { buildPushOrder } from "@/lib/integrations/sync";
import { computeTotals } from "@/lib/money";
import { normalizeNationalAddress } from "@/lib/orders/national-address";
import { createCodOrder, setNationalAddress } from "@/lib/orders/service";
import { createStore, publishStore } from "@/lib/stores/repo";
import { blueprint } from "./fixtures";

let db: Db;
let n = 0;
const customer = { name: "Sara Al-Harbi", phone: "0551234567", city: "Riyadh", address: "Al Narjis district, street 12" };

function shop(edit: (bp: StoreBlueprint) => void = () => {}) {
  const bp = blueprint();
  bp.product.variants = [{ id: "v1", label: "Black" }, { id: "v2", label: "Sand", price: 199 }, { id: "v3", label: " " }];
  edit(bp);
  const s = createStore(db, bp, { merchantId: "M" });
  publishStore(db, s.id);
  return { slug: s.slug, bp };
}
const order = (slug: string, over: Record<string, unknown> = {}) => createCodOrder(db, { slug, customer, ...over }, `key-variant-${n++}`);
const made = (r: ReturnType<typeof order>) => {
  if (r.kind !== "created") throw new Error(JSON.stringify(r));
  return r.order;
};

beforeEach(() => {
  db = createDb(":memory:");
});

describe("colour / size choice", () => {
  it("refuses an order with no choice, an unknown one or an unnamed one", () => {
    const { slug } = shop();
    expect(order(slug)).toMatchObject({ status: 422, code: "variant_required" });
    expect(order(slug, { variantId: "nope" })).toMatchObject({ status: 422, code: "invalid_variant" });
    expect(order(slug, { variantId: "v3" })).toMatchObject({ status: 422, code: "invalid_variant" });
  });

  it("charges the choice's own price and keeps its name on the order", () => {
    const { slug, bp } = shop();
    expect(made(order(slug, { variantId: "v1" }))).toMatchObject({ variantId: "v1", variantLabel: "Black", unitPrice: 14900 });
    expect(made(order(slug, { variantId: "v2", tierId: "t2" }))).toMatchObject({ variantLabel: "Sand", unitPrice: 19900, qty: 2 });
    expect(computeTotals(bp, { variantId: "v2" }).total).toBe(19900);
  });

  it("still takes orders on a store without choices", () => {
    const { slug } = shop((bp) => (bp.product.variants = []));
    expect(made(order(slug))).toMatchObject({ variantId: null, variantLabel: null });
  });

  it("never reuses the id of a remaining choice", () => {
    expect(nextVariantId([])).toBe("v1");
    expect(nextVariantId([{ id: "v3", label: "x" }, { id: "abc", label: "y" }])).toBe("v4");
  });
});

describe("sending the choice to the platform", () => {
  const link: PlatformLink = {
    integrationId: "i", productId: "P", productTitle: "Bottle", syncOrders: true,
    variantMap: { _default: { id: "V1" }, v1: { id: "V1" }, v2: { id: "V2" } },
    tierMap: { t3: { id: "PACK3" } },
  };
  const ids = (r: ReturnType<typeof buildPushOrder>) => (r.ok ? r.order.lines.map((l) => [l.variant.id, l.qty]) : r.error);

  it("sends the chosen variant, and a pack only when it is made of that variant", () => {
    const { slug, bp } = shop();
    const sum = (r: ReturnType<typeof buildPushOrder>) => (r.ok ? r.order.lines.reduce((a, l) => a + l.qty, 0) : 0);
    expect(ids(buildPushOrder(made(order(slug, { variantId: "v1", tierId: "t3" })), bp, link))).toEqual([["PACK3", 1]]);
    const sand = buildPushOrder(made(order(slug, { variantId: "v2", tierId: "t3" })), bp, link);
    expect(sum(sand)).toBe(3);
    expect(sand.ok && sand.order.lines.every((l) => l.variant.id === "V2")).toBe(true);
  });

  it("stops instead of sending the default when the choice isn't mapped", () => {
    const { slug, bp } = shop();
    const o = made(order(slug, { variantId: "v2" }));
    expect(ids(buildPushOrder(o, bp, { ...link, variantMap: { _default: { id: "V1" } } }))).toBe("unmapped_variant");
  });

  it("imports a variant's price only when it differs from the product's", () => {
    const { variants } = linkFor({ id: "i" }, {
      id: "P", title: "Oud", description: "", price: 189, currency: "SAR", images: [],
      variants: [{ id: "A", title: "50", price: 129 }, { id: "B", title: "100", price: 189 }],
    });
    expect(variants).toEqual([{ id: "v1", label: "50", price: 129 }, { id: "v2", label: "100" }]);
    // On sale: a variant still listed at the regular price sells at the sale price.
    const sale = linkFor({ id: "i" }, {
      id: "P", title: "Oud", description: "", price: 150, compareAtPrice: 200, currency: "SAR", images: [],
      variants: [{ id: "A", title: "Red", price: 200 }, { id: "B", title: "Blue", price: 200 }],
    });
    expect(sale.variants).toEqual([{ id: "v1", label: "Red" }, { id: "v2", label: "Blue" }]);
  });
});

describe("Saudi national address", () => {
  it("cleans up what people type and rejects the rest", () => {
    for (const ok of ["RAAA2919", "raaa 2919", "RAAA-2919", "RAAA٢٩١٩"]) expect(normalizeNationalAddress(ok)).toBe("RAAA2919");
    for (const bad of ["", "RAA2919", "RAAA291", "2919RAAA", "RAAA29190", "حي النرجس"]) expect(normalizeNationalAddress(bad)).toBeNull();
  });

  it("is optional by default, can be required, and is only asked on SAR stores", () => {
    const na = (nationalAddress: string) => ({ variantId: "v1", customer: { ...customer, nationalAddress } });
    const { slug } = shop();
    expect(made(order(slug, { variantId: "v1" })).nationalAddress).toBeNull();
    expect(made(order(slug, na("raaa2919"))).nationalAddress).toBe("RAAA2919");
    expect(order(slug, na("near the mosque"))).toMatchObject({ status: 422, code: "invalid_national_address" });
    const req = shop((bp) => (bp.checkout.nationalAddress = "required"));
    expect(order(req.slug, { variantId: "v1" })).toMatchObject({ status: 422, code: "national_address_required" });
    const uae = shop((bp) => {
      bp.checkout.nationalAddress = "required";
      bp.product.currency = "AED";
    });
    expect(made(order(uae.slug, { variantId: "v1" })).nationalAddress).toBeNull();
  });

  it("lets only the owner add it later, and passes it to the platform", () => {
    const { slug, bp } = shop();
    const o = made(order(slug, { variantId: "v1" }));
    expect(setNationalAddress(db, o.id, "RAAA2919", "other")).toEqual({ error: "not_found" });
    expect(setNationalAddress(db, o.id, "nope", "M")).toEqual({ error: "invalid_national_address" });
    const saved = setNationalAddress(db, o.id, "raaa 2919", "M");
    if ("error" in saved) throw new Error(saved.error);
    const pushed = buildPushOrder(saved, bp, {
      integrationId: "i", productId: "P", productTitle: "B", syncOrders: true, tierMap: {}, variantMap: { _default: { id: "V1" }, v1: { id: "V1" } },
    });
    expect(pushed.ok && pushed.order.customer.nationalAddress).toBe("RAAA2919");
    expect(pushed.ok && pushed.order.note).toContain("Option: Black.");
  });
});

import { describe, expect, it } from "vitest";
import { StoreBlueprint } from "@/lib/blueprint/schema";
import { repairCopy, switchLayout } from "@/lib/blueprint/build";
import { mockCopy } from "@/lib/ai/mock";
import { blueprint, input } from "./fixtures";

describe("StoreBlueprint", () => {
  it("fills every later-phase toggle with safe defaults from a minimal object", () => {
    const bp = StoreBlueprint.parse({
      locale: "en",
      layoutMode: "product_only",
      product: { name: "X", price: 10, currency: "USD" },
      copy: { heroHeadline: "Hi" },
      bundles: { tiers: [{ id: "t1", qty: 1, discountPct: 0, label: "One" }] },
    });
    expect(bp.offers.countdown.enabled).toBe(false);
    expect(bp.offers.recentOrderToast.enabled).toBe(false);
    expect(bp.checkout.paymentMethods).toEqual(["cod"]);
    expect(bp.checkout.codOtp.enabled).toBe(false);
    expect(bp.offers.trustBadges.items).toEqual(["cod"]);
    expect(bp.growth.pixels).toEqual({});
    expect(bp.theme.primary).toMatch(/^#/);
  });

  it("rejects bad colors and negative prices", () => {
    const bad = StoreBlueprint.safeParse({ ...blueprint(), theme: { primary: "red" } });
    expect(bad.success).toBe(false);
    const neg = StoreBlueprint.safeParse({ ...blueprint(), product: { ...blueprint().product, price: -1 } });
    expect(neg.success).toBe(false);
  });

  it("product_only hides story sections; switching back restores them", () => {
    const po = blueprint({ layoutMode: "product_only" });
    expect(po.sections.benefits).toBe(false);
    expect(po.sections.faqs).toBe(false);
    expect(po.sections.bundles).toBe(true);
    const lp = switchLayout(po, "landing_page");
    expect(lp.sections.benefits).toBe(true);
    expect(lp.layoutMode).toBe("landing_page");
  });

  it("never seeds invented reviews", () => {
    expect(blueprint().reviews).toEqual([]);
  });
});

describe("repairCopy", () => {
  const req = { input: input(), images: [] };

  it("passes valid output through", () => {
    expect(repairCopy(mockCopy(req), req).status).toBe("valid");
  });

  it("extracts JSON from fenced text", () => {
    const text = "Here you go:\n```json\n" + JSON.stringify(mockCopy(req)) + "\n```";
    expect(repairCopy(text, req).status).toBe("valid");
  });

  it("repairs partial output and keeps the good fields", () => {
    const out = repairCopy({ heroHeadline: "عنوان من الذكاء", benefits: "not-an-array" }, req);
    expect(out.status).toBe("repaired");
    expect(out.copy.heroHeadline).toBe("عنوان من الذكاء");
    expect(Array.isArray(out.copy.benefits)).toBe(true);
  });

  it("falls back on garbage", () => {
    expect(repairCopy("not json at all", req).status).toBe("fallback");
    expect(repairCopy(42, req).status).toBe("fallback");
  });
});

describe("Purchasing Button label", () => {
  it("is Buy Now / اشترِ الآن on product_only and follows layout switches", () => {
    expect(blueprint({ layoutMode: "product_only" }).copy.ctaLabel).toBe("اشترِ الآن");
    const lp = switchLayout(blueprint({ layoutMode: "product_only" }), "landing_page");
    expect(lp.copy.ctaLabel).toBe("اطلب الآن");
    const custom = { ...blueprint(), copy: { ...blueprint().copy, ctaLabel: "احجز الآن" } };
    expect(switchLayout(custom, "product_only").copy.ctaLabel).toBe("احجز الآن");
  });
});

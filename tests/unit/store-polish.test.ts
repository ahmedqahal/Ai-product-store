import { describe, expect, it } from "vitest";
import { defaultTiers } from "@/lib/blueprint/build";
import { readableOn } from "@/lib/blueprint/color";

describe("default bundles", () => {
  it("makes no popularity claim and labels the cheapest-per-piece tier as best value", () => {
    for (const locale of ["ar", "en"] as const) {
      const tiers = defaultTiers(locale);
      expect(tiers.map((t) => t.badge).filter(Boolean)).toEqual([locale === "ar" ? "أفضل قيمة" : "Best value"]);
      expect(tiers.find((t) => t.badge)!.discountPct).toBe(Math.max(...tiers.map((t) => t.discountPct)));
      expect(tiers.some((t) => /[٠-٩]/.test(t.label))).toBe(false);
    }
  });
});

describe("readableOn", () => {
  it("picks white on the bold red accent and dark on amber", () => {
    expect(readableOn("#DC2626")).toBe("#ffffff");
    expect(readableOn("#F59E0B")).toBe("#18181b");
    expect(readableOn("#CA8A04")).toBe("#18181b");
  });
});

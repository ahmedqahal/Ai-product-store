import { describe, expect, it } from "vitest";
import { applyBrandKit, BrandKit, kitFromStore } from "@/lib/brand/schema";
import { blueprint } from "./fixtures";

describe("brand kit", () => {
  it("applies look and filled blocks; empty blocks keep the store's text", () => {
    const bp = blueprint();
    const kit = BrandKit.parse({
      logoUrl: "/media/abcdefghij012345.png",
      primary: "#112233",
      accent: "#445566",
      radius: "none",
      blocks: { deliveryLine: "توصيل خلال ٣ أيام", whatsappNumber: "+966 500000000", faqs: [{ q: "هل يوجد ضمان؟", a: "نعم، سنة." }] },
    });
    const out = applyBrandKit(bp, kit);
    expect(out.theme).toMatchObject({ primary: "#112233", accent: "#445566", radius: "none", logoUrl: "/media/abcdefghij012345.png" });
    expect(out.copy.deliveryLine).toBe("توصيل خلال ٣ أيام");
    expect(out.copy.announcement).toBe(bp.copy.announcement);
    expect(out.checkout.whatsapp.number).toBe("+966 500000000");
    expect(out.checkout.whatsapp.enabled).toBe(bp.checkout.whatsapp.enabled);
    expect(out.faqs.at(-1)?.q).toBe("هل يوجد ضمان؟");
  });

  it("doesn't duplicate FAQs and caps at 12", () => {
    const bp = blueprint();
    const existing = bp.faqs[0];
    const many = Array.from({ length: 12 }, (_, i) => ({ q: `Q${i}`, a: "A" }));
    const out = applyBrandKit(bp, BrandKit.parse({ blocks: { faqs: [existing, ...many.slice(0, 11)] } }));
    expect(out.faqs.filter((f) => f.q === existing.q)).toHaveLength(1);
    expect(out.faqs.length).toBe(12);
  });

  it("round-trips a store's look into a kit", () => {
    const bp = blueprint();
    const kit = kitFromStore(bp);
    expect(kit.primary).toBe(bp.theme.primary);
    expect(kit.blocks.faqs).toEqual(bp.faqs);
    expect(applyBrandKit(bp, kit).faqs).toEqual(bp.faqs);
  });

  it("rejects a logo that isn't one of our uploads", () => {
    expect(BrandKit.safeParse({ logoUrl: "https://evil.example/x.png" }).success).toBe(false);
  });
});

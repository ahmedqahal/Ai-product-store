import { describe, expect, it } from "vitest";
import { mockStudio } from "@/lib/studio/mock";
import { generateStudio, normalizeStudio } from "@/lib/studio/generate";
import { HOOK_ANGLES, StudioResult } from "@/lib/studio/schema";
import { blueprint } from "./fixtures";

describe("Ad-Hook & Listing Studio", () => {
  it.each(["gulf", "msa"] as const)("mock (%s) gives 5 angles, 4-beat 20–30s scripts, listing and FAQs", (tone) => {
    const r = normalizeStudio(mockStudio(blueprint(), tone), blueprint(), tone, "mock");
    expect(StudioResult.safeParse(r).success).toBe(true);
    expect(r.hooks.map((h) => h.angle)).toEqual([...HOOK_ANGLES]);
    for (const sc of r.scripts) {
      expect(sc.beats.map((b) => b.label)).toEqual(["hook", "problem_demo", "proof", "cta"]);
      expect(sc.totalSeconds).toBeGreaterThanOrEqual(20);
      expect(sc.totalSeconds).toBeLessThanOrEqual(30);
    }
    expect(r.listing.bullets.length).toBeGreaterThanOrEqual(3);
    expect(r.locale).toBe("ar");
  });

  it("Gulf and MSA tones produce different Arabic", () => {
    expect(mockStudio(blueprint(), "gulf").hooks[0].text).not.toBe(mockStudio(blueprint(), "msa").hooks[0].text);
  });

  it("only mentions the real bundle discount and COD", () => {
    const r = mockStudio(blueprint({ locale: "en" }), "en");
    const offer = r.hooks.find((h) => h.angle === "seasonal_offer")!.text;
    expect(offer).toContain("25%");
    const noBundle = blueprint({ locale: "en" });
    noBundle.bundles.enabled = false;
    expect(mockStudio(noBundle, "en").hooks.find((h) => h.angle === "seasonal_offer")!.text).not.toMatch(/%/);
  });

  it("repairs partial model output and fills missing angles", () => {
    const bp = blueprint({ locale: "en" });
    const r = normalizeStudio({ ...mockStudio(bp, "en"), hooks: [{ angle: "pain_point", text: "Custom hook", onScreenText: "Custom" }] }, bp, "en", "claude");
    expect(r.status).toBe("repaired");
    expect(r.hooks).toHaveLength(5);
    expect(r.hooks[0].text).toBe("Custom hook");
  });

  it("falls back on garbage", () => {
    const bp = blueprint({ locale: "en" });
    expect(normalizeStudio("nonsense", bp, "en", "claude").status).toBe("fallback");
  });

  it("forces tone to match the store language", async () => {
    process.env.AI_PROVIDER = "mock";
    const en = await generateStudio(blueprint({ locale: "en" }), "gulf");
    expect(en.tone).toBe("en");
    const ar = await generateStudio(blueprint(), "en");
    expect(ar.tone).toBe("gulf");
  });
});

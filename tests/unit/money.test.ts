import { describe, expect, it } from "vitest";
import { computeTotals, formatMoney, toMinor } from "@/lib/money";
import { blueprint } from "./fixtures";

describe("money", () => {
  it("uses 3 decimals for KWD", () => {
    expect(toMinor(1.25, "KWD")).toBe(1250);
    expect(toMinor(1.25, "SAR")).toBe(125);
  });

  it("applies bundle discount server-side", () => {
    const t = computeTotals(blueprint(), { tierId: "t2" });
    expect(t.qty).toBe(2);
    expect(t.subtotal).toBe(29800);
    expect(t.discount).toBe(4470);
    expect(t.total).toBe(25330);
  });

  it("ignores client qty when a tier is chosen and clamps free qty", () => {
    expect(computeTotals(blueprint(), { tierId: "t3", qty: 40 }).qty).toBe(3);
    expect(computeTotals(blueprint(), { tierId: "nope", qty: 999 }).qty).toBe(50);
  });

  it("applies city fee and free-shipping threshold", () => {
    const bp = blueprint();
    bp.shipping = { flatFee: 20, freeAbove: 250, cities: [{ city: "Jeddah", fee: 30 }] };
    expect(computeTotals(bp, { tierId: "t1", city: "jeddah " }).shipping).toBe(3000);
    expect(computeTotals(bp, { tierId: "t1", city: "Riyadh" }).shipping).toBe(2000);
    expect(computeTotals(bp, { tierId: "t3" }).shipping).toBe(0);
  });

  it("formats Arabic prices with Latin digits", () => {
    expect(formatMoney(14900, "SAR", "ar")).toMatch(/149/);
    expect(formatMoney(14900, "SAR", "en")).toMatch(/SAR\s?149/);
  });
});

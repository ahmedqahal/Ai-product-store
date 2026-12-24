import { beforeEach, describe, expect, it } from "vitest";
import { createDb, type Db } from "@/lib/db/client";
import { orderEmailsOn, setOrderEmails } from "@/lib/notify/order-alerts";
import { policySections } from "@/lib/seller/policies";
import { getSeller, saveSeller } from "@/lib/seller/repo";
import { missingSellerDetails, SellerProfile } from "@/lib/seller/schema";
import { blueprint } from "./fixtures";

const full = SellerProfile.parse({
  name: "متجر الاختبار", crNumber: "١٠١٠ ١٢٣٤٥٦", address: "الرياض", phone: "0551234567", email: "help@example.test",
  returns: { enabled: true, days: 14, shippingPaidBy: "seller", note: "سطر أول\n\n سطر ثانٍ " },
});

describe("seller profile", () => {
  let db: Db;
  beforeEach(() => {
    db = createDb(":memory:");
  });

  it("stores Latin digits and rejects bad numbers and return periods under 7 days", () => {
    expect(full.crNumber).toBe("1010123456");
    for (const bad of [{ crNumber: "12" }, { email: "nope" }, { phone: "javascript:1" }, { returns: { days: 6 } }]) expect(SellerProfile.safeParse(bad).success).toBe(false);
  });

  it("is saved per merchant without touching the email switch", () => {
    setOrderEmails(db, "M1", false);
    saveSeller(db, "M1", full);
    expect(getSeller(db, "M1")).toEqual(full);
    expect(getSeller(db, "M2")).toBeNull();
    expect(orderEmailsOn(db, "M1")).toBe(false);
    setOrderEmails(db, "M1", true);
    expect(getSeller(db, "M1")).toEqual(full);
  });

  it("lists what shoppers can't see yet", () => {
    expect(missingSellerDetails(null)).toEqual(["name", "crNumber", "address", "contact", "returns"]);
    expect(missingSellerDetails(SellerProfile.parse({ name: "A", phone: "0551234567" }))).toEqual(["crNumber", "address", "returns"]);
    expect(missingSellerDetails(full)).toEqual([]);
  });
});

describe("policy page", () => {
  const text = (...args: Parameters<typeof policySections>) => policySections(...args).flatMap((s) => s.points).join("\n");

  it("never publishes a return policy the merchant didn't state", () => {
    expect(policySections(blueprint(), null).map((s) => s.id)).toEqual(["privacy"]);
    expect(policySections(blueprint(), { ...full, returns: { ...full.returns, enabled: false } }).map((s) => s.id)).toEqual(["seller", "privacy"]);
  });

  it("states the merchant's terms and their notes", () => {
    const returns = policySections(blueprint(), full).find((s) => s.id === "returns")!.points;
    expect(returns[0]).toContain("14 يومًا");
    expect(returns[1]).toContain("على البائع");
    expect(returns.slice(-2)).toEqual(["سطر أول", "سطر ثانٍ"]);
  });

  it("describes only the tracking and sharing this store really does", () => {
    const bp = blueprint({ locale: "en" });
    expect(text(bp, null)).not.toMatch(/Meta|Shopify|gift|If you agree/);
    bp.growth.pixels.meta = "1234567890";
    bp.growth.consent.required = true;
    bp.offers.gift.enabled = true;
    expect(text(bp, null, { syncPlatform: "shopify" })).toMatch(/gift message[\s\S]*Shopify[\s\S]*If you agree, we use ad measurement tools from: Meta/);
  });
});

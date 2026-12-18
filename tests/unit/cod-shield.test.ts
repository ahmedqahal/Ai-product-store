import { beforeEach, describe, expect, it } from "vitest";
import { scoreCodOrder, type CodRiskInput } from "@/lib/cod-shield/score";
import { MockOtpSender, OTP_MAX_ATTEMPTS, startOtp, verifyOtp } from "@/lib/cod-shield/otp";
import { createDb, type Db } from "@/lib/db/client";
import { orders, otpChallenges } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { createCodOrder, triageOrder } from "@/lib/orders/service";
import { createStore, publishStore } from "@/lib/stores/repo";
import { blueprint } from "./fixtures";

const clean: CodRiskInput = {
  phone: { country: "SA", flags: [] },
  storeCountry: "SA",
  customerName: "Sara Al-Harbi",
  city: "Riyadh",
  address: "Al Narjis district, street 12",
  qty: 2,
  totalMinor: 25330,
  unitPriceMinor: 14900,
  recentOrdersSamePhone: 0,
  otpEnabled: false,
  otpVerified: false,
};

describe("scoreCodOrder", () => {
  it("scores a normal order low with no flags", () => {
    expect(scoreCodOrder(clean)).toEqual({ riskScore: 0, riskLevel: "low", flags: [] });
  });

  it("flags fake-looking phones and thin addresses as high risk", () => {
    const r = scoreCodOrder({ ...clean, phone: { country: "SA", flags: ["repeated_digits", "low_digit_variety"] }, address: "abc" });
    expect(r.flags).toEqual(["phone_repeated_digits", "address_too_short"]);
    expect(r.riskLevel).toBe("high");
  });

  it("detects a missing district in Arabic and English addresses", () => {
    expect(scoreCodOrder({ ...clean, address: "الرياض الرياض" }).flags).toContain("address_missing_district");
    expect(scoreCodOrder({ ...clean, address: "حي النرجس" }).flags).not.toContain("address_missing_district");
    expect(scoreCodOrder({ ...clean, address: "Villa 7 Jumeirah" }).flags).not.toContain("address_missing_district");
  });

  it("escalates repeat orders from the same phone", () => {
    expect(scoreCodOrder({ ...clean, recentOrdersSamePhone: 1 }).flags).toContain("duplicate_phone_recent");
    const many = scoreCodOrder({ ...clean, recentOrdersSamePhone: 3 });
    expect(many.flags).toContain("duplicate_phone_many");
    expect(many.riskLevel).toBe("medium");
  });

  it("flags unusually large orders, foreign phones, unserved cities, fake names", () => {
    expect(scoreCodOrder({ ...clean, qty: 6 }).flags).toContain("high_order_value");
    expect(scoreCodOrder({ ...clean, phone: { country: "??", flags: ["unrecognized_country"] } }).flags).toContain("phone_foreign");
    expect(scoreCodOrder({ ...clean, phone: { country: "AE", flags: [] } }).flags).toContain("phone_country_mismatch");
    expect(scoreCodOrder({ ...clean, servedCities: ["Jeddah"] }).flags).toContain("city_not_served");
    expect(scoreCodOrder({ ...clean, customerName: "aaaaa" }).flags).toContain("name_suspicious");
  });

  it("OTP verification lowers risk; skipping it when required raises it", () => {
    const risky = { ...clean, recentOrdersSamePhone: 1, qty: 6 };
    expect(scoreCodOrder({ ...risky, otpEnabled: true, otpVerified: true }).riskScore).toBeLessThan(scoreCodOrder(risky).riskScore);
    expect(scoreCodOrder({ ...clean, otpEnabled: true }).flags).toContain("otp_not_verified");
  });

  it("is clamped to 0..100", () => {
    const worst = scoreCodOrder({
      ...clean,
      phone: { country: "??", flags: ["repeated_digits", "sequential_digits", "unrecognized_country"] },
      address: "x",
      customerName: "1",
      recentOrdersSamePhone: 5,
      qty: 9,
      otpEnabled: true,
    });
    expect(worst.riskScore).toBe(100);
  });
});

describe("OTP + order gate", () => {
  let db: Db;
  let slug: string;
  let storeId: string;
  const customer = { name: "Sara Al-Harbi", phone: "0551234567", city: "Riyadh", address: "Al Narjis district, street 12" };

  beforeEach(() => {
    db = createDb(":memory:");
    const bp = blueprint();
    bp.checkout.codOtp.enabled = true;
    const store = createStore(db, bp, { merchantId: "m1" });
    publishStore(db, store.id);
    slug = store.slug;
    storeId = store.id;
  });

  it("requires a verified code when OTP is on", () => {
    expect(createCodOrder(db, { slug, tierId: "t2", customer }, "key-otp-00001")).toMatchObject({ status: 422, code: "otp_required" });
  });

  it("mock sender exposes a demo code that verifies once and buys exactly one order", async () => {
    const { challengeId, demoCode } = await startOtp(db, { storeId, phone: "+966551234567", channel: "sms", locale: "ar" }, new MockOtpSender());
    expect(demoCode).toMatch(/^\d{6}$/);
    expect(verifyOtp(db, challengeId, "000000" === demoCode ? "111111" : "000000")).toEqual({ ok: false, reason: "wrong_code" });
    expect(verifyOtp(db, challengeId, demoCode!)).toEqual({ ok: true });

    const first = createCodOrder(db, { slug, tierId: "t2", customer, otpChallengeId: challengeId }, "key-otp-00002");
    expect(first.kind).toBe("created");
    expect(first.kind === "created" && first.order.confirmationStatus).toBe("otp_verified");
    // Same code can't be reused for a second, different order.
    expect(createCodOrder(db, { slug, tierId: "t3", customer, otpChallengeId: challengeId }, "key-otp-00003")).toMatchObject({ code: "otp_required" });
  });

  it("rejects a code verified for a different phone", async () => {
    const { challengeId, demoCode } = await startOtp(db, { storeId, phone: "+966500000001", channel: "sms", locale: "ar" }, new MockOtpSender());
    verifyOtp(db, challengeId, demoCode!);
    expect(createCodOrder(db, { slug, tierId: "t1", customer, otpChallengeId: challengeId }, "key-otp-00004")).toMatchObject({ code: "otp_required" });
  });

  it("locks a challenge after too many wrong attempts", async () => {
    const { challengeId, demoCode } = await startOtp(db, { storeId, phone: "+966551234567", channel: "sms", locale: "ar" }, new MockOtpSender());
    const wrong = demoCode === "123456" ? "654321" : "123456";
    for (let i = 0; i < OTP_MAX_ATTEMPTS; i++) verifyOtp(db, challengeId, wrong);
    expect(verifyOtp(db, challengeId, demoCode!)).toEqual({ ok: false, reason: "too_many_attempts" });
  });

  it("only stores a hash of the code", async () => {
    const { challengeId, demoCode } = await startOtp(db, { storeId, phone: "+966551234567", channel: "sms", locale: "ar" }, new MockOtpSender());
    const row = db.select().from(otpChallenges).where(eq(otpChallenges.id, challengeId)).get()!;
    expect(row.codeHash).not.toContain(demoCode);
    expect(row.codeHash).toHaveLength(64);
  });
});

describe("triageOrder", () => {
  it("confirms, holds and cancels; cancelled is final", () => {
    const db = createDb(":memory:");
    const store = createStore(db, blueprint(), { merchantId: "m1" });
    publishStore(db, store.id);
    const r = createCodOrder(db, { slug: store.slug, tierId: "t1", customer: { name: "Sara Al-Harbi", phone: "0551234567", city: "Riyadh", address: "Al Narjis district, street 12" } }, "key-tri-00001");
    if (r.kind === "error") throw new Error(r.code);
    const id = r.order.id;
    expect(triageOrder(db, id, "hold", "m1")).toMatchObject({ confirmationStatus: "flagged", status: "pending_confirmation" });
    expect(triageOrder(db, id, "confirm", "m1")).toMatchObject({ confirmationStatus: "confirmed", status: "confirmed" });
    expect(triageOrder(db, id, "cancel", "m1")).toMatchObject({ status: "cancelled" });
    expect(triageOrder(db, id, "confirm", "m1")).toEqual({ error: "not_allowed" });
    expect(triageOrder(db, "nope", "confirm", "m1")).toEqual({ error: "not_found" });
    // Another merchant can't see or change it.
    expect(triageOrder(db, id, "cancel", "m2")).toEqual({ error: "not_found" });
    expect(db.select().from(orders).all()).toHaveLength(1);
  });
});

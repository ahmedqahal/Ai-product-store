import { z } from "zod";

/**
 * COD Shield risk scoring. Pure and deterministic so it is easy to test and
 * to explain to a merchant: every point comes from a named flag.
 *
 * Scores are additive, clamped to 0..100. Thresholds: <30 low, <60 medium,
 * otherwise high. Tune weights here; the dashboard shows the flags verbatim.
 */

export const RISK_FLAGS = [
  "phone_repeated_digits",
  "phone_sequential_digits",
  "phone_low_variety",
  "phone_foreign",
  "phone_country_mismatch",
  "address_too_short",
  "address_missing_district",
  "city_not_served",
  "name_suspicious",
  "duplicate_phone_recent",
  "duplicate_phone_many",
  "high_order_value",
  "otp_not_verified",
] as const;
export type RiskFlag = (typeof RISK_FLAGS)[number];

export const WEIGHTS: Record<RiskFlag, number> = {
  phone_repeated_digits: 40,
  phone_sequential_digits: 35,
  phone_low_variety: 25,
  phone_foreign: 15,
  phone_country_mismatch: 10,
  address_too_short: 20,
  address_missing_district: 10,
  city_not_served: 10,
  name_suspicious: 15,
  duplicate_phone_recent: 20,
  duplicate_phone_many: 35,
  high_order_value: 15,
  otp_not_verified: 10,
};

/** Verified phones are much less likely to be fake orders. */
export const OTP_VERIFIED_CREDIT = 25;

export const RiskLevel = z.enum(["low", "medium", "high"]);
export type RiskLevel = z.infer<typeof RiskLevel>;

export const CodRiskInput = z.object({
  phone: z.object({
    country: z.string(),
    /** Flags from normalizePhone(): repeated_digits, sequential_digits, low_digit_variety, unrecognized_country */
    flags: z.array(z.string()),
  }),
  storeCountry: z.string(),
  customerName: z.string(),
  city: z.string(),
  address: z.string(),
  /** Cities the merchant ships to; empty = no restriction. */
  servedCities: z.array(z.string()).default([]),
  qty: z.number().int().min(1),
  totalMinor: z.number().int().nonnegative(),
  unitPriceMinor: z.number().int().nonnegative(),
  /** Orders from the same phone at this store in the look-back window (excluding this one). */
  recentOrdersSamePhone: z.number().int().min(0),
  otpEnabled: z.boolean(),
  otpVerified: z.boolean(),
});
export type CodRiskInput = z.input<typeof CodRiskInput>;

export type CodRisk = { riskScore: number; riskLevel: RiskLevel; flags: RiskFlag[] };

/** Words that usually mark a district / neighbourhood in Gulf addresses. */
const DISTRICT_HINT = /(حي|حى|منطقة|شارع|طريق|مجمع|بلوك|قطعة|district|street|st\.|road|rd\.|block|area|building|bldg|villa|apt|\d)/i;

export function levelFor(score: number): RiskLevel {
  return score < 30 ? "low" : score < 60 ? "medium" : "high";
}

export function scoreCodOrder(raw: CodRiskInput): CodRisk {
  const i = CodRiskInput.parse(raw);
  const flags: RiskFlag[] = [];

  if (i.phone.flags.includes("repeated_digits")) flags.push("phone_repeated_digits");
  if (i.phone.flags.includes("sequential_digits")) flags.push("phone_sequential_digits");
  if (i.phone.flags.includes("low_digit_variety") && !flags.includes("phone_repeated_digits")) flags.push("phone_low_variety");
  if (i.phone.flags.includes("unrecognized_country")) flags.push("phone_foreign");
  else if (i.phone.country !== i.storeCountry) flags.push("phone_country_mismatch");

  const address = i.address.trim();
  if (address.length < 8) flags.push("address_too_short");
  else if (!DISTRICT_HINT.test(address) && address.split(/\s+/).length < 3) flags.push("address_missing_district");

  if (i.servedCities.length) {
    const norm = (x: string) => x.trim().toLowerCase();
    if (!i.servedCities.some((c) => norm(c) === norm(i.city))) flags.push("city_not_served");
  }

  const name = i.customerName.trim();
  if (name.length < 3 || /\d/.test(name) || /(.)\1{3,}/u.test(name)) flags.push("name_suspicious");

  if (i.recentOrdersSamePhone >= 2) flags.push("duplicate_phone_many");
  else if (i.recentOrdersSamePhone === 1) flags.push("duplicate_phone_recent");

  if (i.qty >= 5 || (i.unitPriceMinor > 0 && i.totalMinor >= i.unitPriceMinor * 4)) flags.push("high_order_value");

  if (i.otpEnabled && !i.otpVerified) flags.push("otp_not_verified");

  let score = flags.reduce((sum, f) => sum + WEIGHTS[f], 0);
  if (i.otpVerified) score -= OTP_VERIFIED_CREDIT;
  const riskScore = Math.max(0, Math.min(100, score));
  return { riskScore, riskLevel: levelFor(riskScore), flags };
}

/** Human-readable labels for the merchant dashboard. */
export const FLAG_LABELS: Record<RiskFlag, { en: string; ar: string }> = {
  phone_repeated_digits: { en: "Phone has repeated digits", ar: "رقم الجوال بأرقام مكررة" },
  phone_sequential_digits: { en: "Phone is a sequential pattern", ar: "رقم الجوال بنمط متسلسل" },
  phone_low_variety: { en: "Phone uses very few distinct digits", ar: "رقم الجوال بأرقام قليلة التنوع" },
  phone_foreign: { en: "Phone not from a supported country", ar: "رقم من دولة غير مدعومة" },
  phone_country_mismatch: { en: "Phone country differs from store country", ar: "دولة الرقم تختلف عن دولة المتجر" },
  address_too_short: { en: "Address is too short", ar: "العنوان قصير جدًا" },
  address_missing_district: { en: "Address has no district or street", ar: "العنوان بدون حي أو شارع" },
  city_not_served: { en: "City not in your shipping list", ar: "المدينة خارج مناطق الشحن" },
  name_suspicious: { en: "Name looks fake", ar: "الاسم يبدو غير حقيقي" },
  duplicate_phone_recent: { en: "Same phone ordered in the last 24h", ar: "نفس الرقم طلب خلال 24 ساعة" },
  duplicate_phone_many: { en: "Same phone ordered 2+ times in 24h", ar: "نفس الرقم طلب مرتين أو أكثر خلال 24 ساعة" },
  high_order_value: { en: "Unusually large order", ar: "طلب أكبر من المعتاد" },
  otp_not_verified: { en: "Phone not verified by code", ar: "الرقم غير موثّق برمز" },
};

export const CURRENCY_COUNTRY: Record<string, string> = {
  SAR: "SA", AED: "AE", KWD: "KW", QAR: "QA", BHD: "BH", OMR: "OM", EGP: "EG",
};

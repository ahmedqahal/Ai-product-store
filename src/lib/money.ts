import type { BundleTier, Currency, Locale, StoreBlueprint } from "@/lib/blueprint/schema";

/** ISO 4217 minor-unit exponents. KWD, BHD and OMR use 3 decimals. */
const EXPONENT: Record<Currency, number> = {
  SAR: 2, AED: 2, KWD: 3, QAR: 2, BHD: 3, OMR: 3, EGP: 2, USD: 2, EUR: 2,
};

export function toMinor(amount: number, currency: Currency): number {
  return Math.round(amount * 10 ** EXPONENT[currency]);
}

export function fromMinor(minor: number, currency: Currency): number {
  return minor / 10 ** EXPONENT[currency];
}

export function formatMoney(minor: number, currency: Currency, locale: Locale): string {
  const value = fromMinor(minor, currency);
  // Arabic UI with Latin digits reads best for prices in the Gulf (e.g. "149 ر.س").
  const tag = locale === "ar" ? "ar-SA-u-nu-latn" : "en-US";
  const whole = Number.isInteger(value);
  return new Intl.NumberFormat(tag, {
    style: "currency",
    currency,
    minimumFractionDigits: whole ? 0 : EXPONENT[currency],
    maximumFractionDigits: EXPONENT[currency],
  }).format(value);
}

export function formatAmount(amount: number, currency: Currency, locale: Locale): string {
  return formatMoney(toMinor(amount, currency), currency, locale);
}

export type Totals = {
  currency: Currency;
  qty: number;
  unitPrice: number; // minor
  subtotal: number; // minor, before discount
  discount: number; // minor
  shipping: number; // minor
  total: number; // minor
  tierId: string | null;
};

export function findTier(bp: StoreBlueprint, tierId: string | null | undefined): BundleTier | null {
  if (!bp.bundles.enabled) return null;
  return bp.bundles.tiers.find((t) => t.id === tierId) ?? null;
}

/**
 * Server-authoritative price calculation. Clients send a tier id / quantity,
 * never amounts. Phase 2 adds order bump and per-city shipping rules here.
 */
export function computeTotals(
  bp: StoreBlueprint,
  input: { tierId?: string | null; qty?: number; city?: string },
): Totals {
  const currency = bp.product.currency;
  const unitPrice = toMinor(bp.product.price, currency);
  const tier = findTier(bp, input.tierId);
  const qty = tier ? tier.qty : Math.max(1, Math.min(input.qty ?? 1, 50));
  const subtotal = unitPrice * qty;
  const discount = tier ? Math.round((subtotal * tier.discountPct) / 100) : 0;
  const afterDiscount = subtotal - discount;

  const cityRule = input.city
    ? bp.shipping.cities.find((c) => c.city.trim().toLowerCase() === input.city!.trim().toLowerCase())
    : undefined;
  const fee = toMinor(cityRule?.fee ?? bp.shipping.flatFee, currency);
  const freeAboveMajor = cityRule?.freeAbove ?? bp.shipping.freeAbove;
  const free = freeAboveMajor !== undefined && afterDiscount >= toMinor(freeAboveMajor, currency);
  const shipping = free ? 0 : fee;

  return {
    currency,
    qty,
    unitPrice,
    subtotal,
    discount,
    shipping,
    total: afterDiscount + shipping,
    tierId: tier?.id ?? null,
  };
}

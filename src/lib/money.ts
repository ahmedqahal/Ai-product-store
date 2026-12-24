import { priceOf } from "@/lib/blueprint/variants";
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
  bump: number; // minor, order bump add-on
  total: number; // minor
  tierId: string | null;
  /** Minor units of goods still needed for free shipping; null when there is no threshold or it is met. */
  freeShippingGap: number | null;
};

export type TotalsInput = {
  /** Chosen colour/size; may carry its own price. */
  variantId?: string | null;
  tierId?: string | null;
  qty?: number;
  city?: string;
  /** Shopper ticked the order bump. */
  bump?: boolean;
  /** Shopper accepted the exit-intent offer. */
  offer?: "exit" | null;
};

/** Case- and space-insensitive city match against the merchant's shipping list. */
export function findCityRule(bp: StoreBlueprint, city: string | undefined) {
  if (!city) return undefined;
  const key = city.trim().toLowerCase().replace(/\s+/g, " ");
  return bp.shipping.cities.find((c) => c.city.trim().toLowerCase().replace(/\s+/g, " ") === key);
}

export function findTier(bp: StoreBlueprint, tierId: string | null | undefined): BundleTier | null {
  if (!bp.bundles.enabled) return null;
  return bp.bundles.tiers.find((t) => t.id === tierId) ?? null;
}

/**
 * Server-authoritative price calculation. Clients send choices (tier,
 * quantity, city, bump, offer), never amounts. The storefront runs the same
 * function so what the shopper sees is what the server charges.
 */
export function computeTotals(bp: StoreBlueprint, input: TotalsInput): Totals {
  const currency = bp.product.currency;
  const unitPrice = toMinor(priceOf(bp, input.variantId), currency);
  const tier = findTier(bp, input.tierId);
  const qty = tier ? tier.qty : Math.max(1, Math.min(input.qty ?? 1, 50));
  const subtotal = unitPrice * qty;
  const tierDiscount = tier ? Math.round((subtotal * tier.discountPct) / 100) : 0;
  const exit = input.offer === "exit" && bp.offers.exitIntent.enabled ? bp.offers.exitIntent : null;
  const exitDiscount = exit && exit.discountPct > 0 ? Math.round(((subtotal - tierDiscount) * exit.discountPct) / 100) : 0;
  const discount = tierDiscount + exitDiscount;
  const afterDiscount = subtotal - discount;

  const ob = bp.offers.orderBump;
  const bump = input.bump && ob.enabled && ob.label.trim() && ob.price > 0 ? toMinor(ob.price, currency) : 0;

  const cityRule = findCityRule(bp, input.city);
  const fee = toMinor(cityRule?.fee ?? bp.shipping.flatFee, currency);
  const freeAboveMajor = cityRule?.freeAbove ?? bp.shipping.freeAbove;
  const threshold = freeAboveMajor !== undefined && freeAboveMajor > 0 ? toMinor(freeAboveMajor, currency) : null;
  const goods = afterDiscount + bump;
  const free = (threshold !== null && goods >= threshold) || Boolean(exit?.freeShipping) || fee === 0;
  const shipping = free ? 0 : fee;

  return {
    currency,
    qty,
    unitPrice,
    subtotal,
    discount,
    shipping,
    bump,
    total: afterDiscount + bump + shipping,
    tierId: tier?.id ?? null,
    freeShippingGap: threshold !== null && !free ? threshold - goods : null,
  };
}

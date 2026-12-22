import { z } from "zod";

/**
 * StoreBlueprint is the single source of truth for a one-product store.
 * The editor edits it, the storefront renders it, the AI fills part of it.
 *
 * Every later-phase option already exists here with a safe default (off),
 * so phases add UI on top of the same shape instead of changing its meaning.
 * Nested objects use `.prefault({})` so a partial object (e.g. AI output or
 * an older saved store) is filled with defaults rather than rejected.
 */

export const LOCALES = ["ar", "en"] as const;
export const Locale = z.enum(LOCALES);
export type Locale = z.infer<typeof Locale>;

export const CURRENCIES = ["SAR", "AED", "KWD", "QAR", "BHD", "OMR", "EGP", "USD", "EUR"] as const;
export const Currency = z.enum(CURRENCIES);
export type Currency = z.infer<typeof Currency>;

export const LAYOUT_MODES = ["landing_page", "product_only"] as const;
export const LayoutMode = z.enum(LAYOUT_MODES);
export type LayoutMode = z.infer<typeof LayoutMode>;

export const THEME_PRESETS = ["clean", "bold", "warm"] as const;
export const ThemePreset = z.enum(THEME_PRESETS);
export type ThemePreset = z.infer<typeof ThemePreset>;

export const PAYMENT_METHODS = ["cod", "moyasar", "tap", "stripe"] as const;
export const PaymentMethod = z.enum(PAYMENT_METHODS);
export type PaymentMethod = z.infer<typeof PaymentMethod>;

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Expected #RRGGBB");
const shortText = (max: number) => z.string().trim().max(max);

export const ProductImage = z.object({
  url: z.string().min(1).max(2048),
  alt: shortText(200).default(""),
  /** Phase 4: AI-enhanced version; `useEnhanced` picks which one is shown. */
  enhancedUrl: z.string().max(2048).optional(),
  useEnhanced: z.boolean().default(false),
});
export type ProductImage = z.infer<typeof ProductImage>;

export const Variant = z.object({
  id: z.string().min(1).max(40),
  label: shortText(60),
  /** Own price in major units (e.g. a bigger size). Empty = the product's price. */
  price: z.number().nonnegative().max(1_000_000).optional(),
});
export type Variant = z.infer<typeof Variant>;

export const Product = z.object({
  name: shortText(120).min(1),
  tagline: shortText(160).default(""),
  summary: shortText(600).default(""),
  /** Major units (e.g. 149.00 SAR). Converted to minor units for any money math. */
  price: z.number().nonnegative().max(1_000_000),
  compareAtPrice: z.number().nonnegative().max(1_000_000).optional(),
  currency: Currency,
  images: z.array(ProductImage).max(8).default([]),
  variants: z.array(Variant).max(12).default([]),
});
export type Product = z.infer<typeof Product>;

export const TitledText = z.object({ title: shortText(120), body: shortText(600) });

export const Benefit = z.object({
  title: shortText(80),
  body: shortText(280),
  icon: z.enum(["spark", "shield", "truck", "clock", "heart", "star", "leaf", "bolt"]).default("spark"),
});

export const Copy = z.object({
  announcement: shortText(140).default(""),
  heroHeadline: shortText(140).min(1),
  heroSubheadline: shortText(280).default(""),
  ctaLabel: shortText(40).default(""),
  problem: TitledText.optional(),
  solution: TitledText.optional(),
  benefits: z.array(Benefit).max(8).default([]),
  howItWorks: z.array(TitledText).max(6).default([]),
  deliveryLine: shortText(200).default(""),
  guaranteeLine: shortText(200).default(""),
});
export type Copy = z.infer<typeof Copy>;

export const BundleTier = z.object({
  id: z.string().min(1).max(20),
  qty: z.number().int().min(1).max(20),
  discountPct: z.number().min(0).max(90),
  label: shortText(60),
  badge: shortText(40).optional(),
});
export type BundleTier = z.infer<typeof BundleTier>;

export const Bundles = z.object({
  enabled: z.boolean().default(true),
  tiers: z.array(BundleTier).min(1).max(5),
  defaultTierId: z.string().max(20).optional(),
});

/** Reviews are merchant-entered only. The AI never invents customer reviews. */
export const Review = z.object({
  name: shortText(60),
  city: shortText(60).default(""),
  rating: z.number().int().min(1).max(5),
  text: shortText(500),
});

export const Faq = z.object({ q: shortText(200), a: shortText(800) });

export const Comparison = z.object({
  enabled: z.boolean().default(false),
  mode: z.enum(["vs", "before_after"]).default("vs"),
  leftLabel: shortText(60).default(""),
  rightLabel: shortText(60).default(""),
  rows: z.array(z.object({ left: shortText(120), right: shortText(120) })).max(8).default([]),
  beforeImage: z.string().max(2048).optional(),
  afterImage: z.string().max(2048).optional(),
});

/** Which landing sections are visible. product_only hides the story by default. */
export const Sections = z.object({
  announcement: z.boolean().default(true),
  problemSolution: z.boolean().default(true),
  benefits: z.boolean().default(true),
  howItWorks: z.boolean().default(true),
  comparison: z.boolean().default(false),
  bundles: z.boolean().default(true),
  reviews: z.boolean().default(true),
  faqs: z.boolean().default(true),
});
export type Sections = z.infer<typeof Sections>;

export const Theme = z.object({
  preset: ThemePreset.default("clean"),
  primary: hexColor.default("#0F766E"),
  accent: hexColor.default("#F59E0B"),
  radius: z.enum(["none", "md", "xl"]).default("xl"),
  /** Phase 4: logo from the brand kit, shown at the top of the store. */
  logoUrl: z.string().max(2048).optional(),
});

export const ShippingCityRule = z.object({
  city: shortText(60),
  fee: z.number().nonnegative().max(10_000),
  freeAbove: z.number().nonnegative().optional(),
});

export const EVENT_PRESETS = ["none", "ramadan", "eid_fitr", "eid_adha", "national_day_sa", "founding_day_sa", "white_friday"] as const;
export type EventPreset = (typeof EVENT_PRESETS)[number];
export const TRUST_BADGES = ["cod", "fast_shipping", "easy_replacement", "quality_checked"] as const;

/**
 * Phase 2 options, all off by default. Urgency and social proof must be
 * true: the countdown ends at a real time and disappears after it, low
 * stock is the merchant's own count, and the order toast shows only real
 * recent orders (city and time, never names).
 */
export const Offers = z.object({
  countdown: z.object({ enabled: z.boolean().default(false), endsAt: z.string().optional() }).prefault({}),
  lowStock: z.object({ enabled: z.boolean().default(false), count: z.number().int().min(1).max(999).default(7) }).prefault({}),
  freeShippingBar: z.object({ enabled: z.boolean().default(false) }).prefault({}),
  eventPreset: z.enum(EVENT_PRESETS).default("none"),
  calendar: z.enum(["gregorian", "hijri", "both"]).default("gregorian"),
  trustBadges: z
    .object({
      enabled: z.boolean().default(true),
      items: z.array(z.enum(TRUST_BADGES)).default(["cod"]), // other badges are merchant promises: opt-in only
    })
    .prefault({}),
  recentOrderToast: z.object({ enabled: z.boolean().default(false) }).prefault({}),
  /** Shown once per visit when a shopper is about to leave. Applied on the server via `offer: "exit"`. */
  exitIntent: z
    .object({ enabled: z.boolean().default(false), discountPct: z.number().min(0).max(50).default(0), freeShipping: z.boolean().default(false) })
    .prefault({}),
  orderBump: z.object({ enabled: z.boolean().default(false), label: shortText(80).default(""), price: z.number().nonnegative().max(100_000).default(0) }).prefault({}),
  gift: z.object({ enabled: z.boolean().default(false) }).prefault({}),
  quantitySelector: z.object({ enabled: z.boolean().default(false), max: z.number().int().min(1).max(50).default(10) }).prefault({}),
  /** "Add one more at X% off" on the receipt, while the COD order is still unconfirmed. */
  postPurchase: z.object({ enabled: z.boolean().default(false), discountPct: z.number().min(0).max(50).default(10) }).prefault({}),
});

export const Shipping = z.object({
  flatFee: z.number().nonnegative().max(10_000).default(0),
  freeAbove: z.number().nonnegative().optional(),
  cities: z.array(ShippingCityRule).max(100).default([]),
});

export const Checkout = z.object({
  paymentMethods: z.array(PaymentMethod).min(1).default(["cod"]),
  codOtp: z.object({ enabled: z.boolean().default(false), channel: z.enum(["sms", "whatsapp"]).default("sms") }).prefault({}),
  /**
   * Saudi short national address (e.g. RAAA2919) at checkout. Carriers in
   * Saudi Arabia need one to deliver a parcel. Shown on SAR stores only.
   */
  nationalAddress: z.enum(["off", "optional", "required"]).default("optional"),
  whatsapp: z.object({ enabled: z.boolean().default(false), number: shortText(20).default("") }).prefault({}),
});

/**
 * Ad pixel IDs, checked against each platform's ID format so a typo can't
 * inject anything into the page. Empty = that pixel isn't loaded (no-op).
 */
export const PIXEL_FORMATS = {
  meta: /^\d{10,20}$/,
  tiktok: /^[A-Z0-9]{15,25}$/,
  snap: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  ga4: /^G-[A-Z0-9]{4,15}$/,
} as const;
const pixelId = (re: RegExp) => z.union([z.literal(""), z.string().trim().regex(re)]).optional();

/** Phase 5 options. */
export const Growth = z.object({
  pixels: z
    .object({
      meta: pixelId(PIXEL_FORMATS.meta),
      tiktok: pixelId(PIXEL_FORMATS.tiktok),
      snap: pixelId(PIXEL_FORMATS.snap),
      ga4: pixelId(PIXEL_FORMATS.ga4),
    })
    .prefault({}),
  /**
   * Phase 7: ask shoppers before loading ad pixels (Saudi PDPL, GDPR). Our own
   * anonymous funnel counter isn't third-party tracking and isn't gated.
   */
  consent: z.object({ required: z.boolean().default(false) }).prefault({}),
  outboundWebhookUrl: z.union([z.literal(""), z.string().url().max(2048).regex(/^https:\/\//, "https only")]).optional(),
  /**
   * A/B split: this store's link shows `variantStoreId` (another published
   * store of the same merchant, usually a clone) to `splitPct`% of visitors.
   */
  abTest: z
    .object({
      enabled: z.boolean().default(false),
      variantStoreId: z.string().max(40).optional(),
      splitPct: z.number().int().min(5).max(95).default(50),
      startedAt: z.string().optional(),
    })
    .prefault({}),
});

export const StoreBlueprint = z.object({
  schemaVersion: z.literal(1).default(1),
  locale: Locale,
  layoutMode: LayoutMode,
  theme: Theme.prefault({}),
  product: Product,
  copy: Copy,
  bundles: Bundles,
  reviews: z.array(Review).max(30).default([]),
  faqs: z.array(Faq).max(12).default([]),
  comparison: Comparison.prefault({}),
  sections: Sections.prefault({}),
  offers: Offers.prefault({}),
  shipping: Shipping.prefault({}),
  checkout: Checkout.prefault({}),
  growth: Growth.prefault({}),
});
export type StoreBlueprint = z.infer<typeof StoreBlueprint>;
/** What a caller may pass in before defaults are applied. */
export type StoreBlueprintInput = z.input<typeof StoreBlueprint>;

import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex, primaryKey } from "drizzle-orm/sqlite-core";
import type { SellerProfile } from "@/lib/seller/schema";
import type { StoreBlueprint } from "@/lib/blueprint/schema";
import type { StudioResult } from "@/lib/studio/schema";
import type { BrandKit } from "@/lib/brand/schema";

const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`);

export const stores = sqliteTable(
  "stores",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull(),
    /** Owner (user.id). "demo" = created before sign-in existed; moved to the first account. */
    merchantId: text("merchant_id").notNull().default("demo"),
    draft: text("draft", { mode: "json" }).$type<StoreBlueprint>().notNull(),
    published: text("published", { mode: "json" }).$type<StoreBlueprint>(),
    aiProvider: text("ai_provider"),
    aiStatus: text("ai_status"),
    /** Last Ad-Hook & Listing Studio result, so it survives a reload. */
    studio: text("studio", { mode: "json" }).$type<StudioResult>(),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`),
    publishedAt: integer("published_at", { mode: "timestamp_ms" }),
    /** Phase 5: <subdomain>.<STORE_ROOT_DOMAIN>, and the HMAC secret for outbound webhooks. */
    subdomain: text("subdomain"),
    webhookSecret: text("webhook_secret"),
    /** Phase 6: the Shopify/Salla/Zid product this store sells, and how its choices map to that product's variants. */
    platformLink: text("platform_link", { mode: "json" }).$type<PlatformLink>(),
  },
  (t) => [uniqueIndex("stores_slug_uq").on(t.slug), index("stores_merchant_idx").on(t.merchantId), uniqueIndex("stores_subdomain_uq").on(t.subdomain)],
);

export type OrderFlags = string[];

export const PLATFORMS = ["shopify", "salla", "zid"] as const;
export type Platform = (typeof PLATFORMS)[number];

/** One line on the platform: which variant, by id and SKU (Salla and Zid order by SKU). */
export type ExternalVariantRef = { id: string; sku?: string; title?: string };

export type PlatformLink = {
  integrationId: string;
  productId: string;
  productTitle: string;
  /** Our variant id (or "_default" when the store has none) -> the platform variant. */
  variantMap: Record<string, ExternalVariantRef>;
  /** Optional: a bundle tier sold as its own platform variant ("Pack of 3"). Sent as qty 1 of that variant. */
  tierMap: Record<string, ExternalVariantRef>;
  syncOrders: boolean;
};

export const orders = sqliteTable(
  "orders",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id").notNull().references(() => stores.id),
    status: text("status", { enum: ["pending_confirmation", "confirmed", "shipped", "delivered", "cancelled", "returned"] })
      .notNull()
      .default("pending_confirmation"),
    paymentMethod: text("payment_method", { enum: ["cod", "moyasar", "tap", "stripe"] }).notNull(),
    paymentStatus: text("payment_status", { enum: ["unpaid", "pending", "paid", "failed", "refunded"] }).notNull(),
    customerName: text("customer_name").notNull(),
    phone: text("phone").notNull(),
    phoneCountry: text("phone_country"),
    city: text("city").notNull(),
    address: text("address").notNull(),
    /** Saudi short national address (RAAA2919), format-checked. */
    nationalAddress: text("national_address"),
    tierId: text("tier_id"),
    variantId: text("variant_id"),
    /** The choice's name when the order was placed, so later edits don't change what to ship. */
    variantLabel: text("variant_label"),
    qty: integer("qty").notNull(),
    currency: text("currency").notNull(),
    unitPrice: integer("unit_price").notNull(),
    subtotal: integer("subtotal").notNull(),
    discount: integer("discount").notNull(),
    shipping: integer("shipping").notNull(),
    /** Phase 2: order-bump add-on (minor units), exit offer, gift, post-purchase upsell. */
    bump: integer("bump").notNull().default(0),
    bumpLabel: text("bump_label"),
    offer: text("offer"),
    isGift: integer("is_gift", { mode: "boolean" }).notNull().default(false),
    giftNote: text("gift_note"),
    upsellQty: integer("upsell_qty").notNull().default(0),
    total: integer("total").notNull(),
    flags: text("flags", { mode: "json" }).$type<OrderFlags>().notNull().default(sql`'[]'`),
    locale: text("locale").notNull(),
    /** Phase 5 attribution: anonymous visitor id, A/B test and arm, ad source. No personal data. */
    visitorId: text("visitor_id"),
    abTestId: text("ab_test_id"),
    abArm: text("ab_arm", { enum: ["a", "b"] }),
    utmSource: text("utm_source"),
    utmCampaign: text("utm_campaign"),
    /** Phase 6: copy of the order in the merchant's Shopify/Salla/Zid admin. */
    syncStatus: text("sync_status", { enum: ["none", "pending", "synced", "failed", "needs_setup"] }).notNull().default("none"),
    externalOrderId: text("external_order_id"),
    syncError: text("sync_error"),
    syncAttempts: integer("sync_attempts").notNull().default(0),
    /** Delivery follow-up, set by the merchant. */
    trackingNumber: text("tracking_number"),
    shippedAt: integer("shipped_at", { mode: "timestamp_ms" }),
    deliveredAt: integer("delivered_at", { mode: "timestamp_ms" }),
    returnedAt: integer("returned_at", { mode: "timestamp_ms" }),
    /** New-order email to the merchant. "none" = email off when the order came in. */
    alertStatus: text("alert_status", { enum: ["none", "pending", "sent", "failed"] }).notNull().default("none"),
    alertAttempts: integer("alert_attempts").notNull().default(0),
    /** COD Shield */
    riskScore: integer("risk_score").notNull().default(0),
    riskLevel: text("risk_level", { enum: ["low", "medium", "high"] }).notNull().default("low"),
    confirmationStatus: text("confirmation_status", { enum: ["unverified", "otp_verified", "confirmed", "flagged"] })
      .notNull()
      .default("unverified"),
    createdAt: createdAt(),
    // SQLite can't ALTER-ADD a column with an expression default, so the app sets it.
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().default(sql`0`).$defaultFn(() => new Date()),
  },
  (t) => [index("orders_store_idx").on(t.storeId, t.createdAt), index("orders_phone_idx").on(t.storeId, t.phone, t.createdAt)],
);

/** COD phone verification codes. Only a hash of the code is stored. */
export const otpChallenges = sqliteTable(
  "otp_challenges",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id").notNull().references(() => stores.id),
    phone: text("phone").notNull(), // E.164
    channel: text("channel", { enum: ["sms", "whatsapp"] }).notNull(),
    codeHash: text("code_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    verifiedAt: integer("verified_at", { mode: "timestamp_ms" }),
    consumedAt: integer("consumed_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
  },
  (t) => [index("otp_phone_idx").on(t.storeId, t.phone, t.createdAt)],
);

/** Prevents duplicate orders on retries / double taps / replayed webhooks. */
export const idempotencyKeys = sqliteTable("idempotency_keys", {
  key: text("key").primaryKey(), // scope:key
  requestHash: text("request_hash").notNull(),
  resourceId: text("resource_id").notNull(),
  createdAt: createdAt(),
});

export type StoreRow = typeof stores.$inferSelect;
export type OrderRow = typeof orders.$inferSelect;
export type OtpChallengeRow = typeof otpChallenges.$inferSelect;

// ── Merchant accounts (Better Auth core tables + phone-number plugin) ──────
// Column names follow Better Auth's defaults so its Drizzle adapter maps 1:1.

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
  image: text("image"),
  phoneNumber: text("phone_number").unique(),
  phoneNumberVerified: integer("phone_number_verified", { mode: "boolean" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", { mode: "timestamp_ms" }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp_ms" }),
    scope: text("scope"),
    password: text("password"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

export type UserRow = typeof user.$inferSelect;

/** Phase 4: one brand kit per merchant (logo, colours, saved text blocks). */
export const brandKits = sqliteTable("brand_kits", {
  merchantId: text("merchant_id").primaryKey(),
  kit: text("kit", { mode: "json" }).$type<BrandKit>().notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`),
});

/** Per-merchant preferences. No row = defaults. */
export const merchantSettings = sqliteTable("merchant_settings", {
  merchantId: text("merchant_id").primaryKey(),
  /** Email the merchant (their sign-in address) about each new order. */
  orderEmails: integer("order_emails", { mode: "boolean" }).notNull().default(true),
  /** Business details and return policy shown on every store (lib/seller/schema.ts). */
  seller: text("seller", { mode: "json" }).$type<SellerProfile>(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`),
});

// ── Phase 5: growth ─────────────────────────────────────────────────────────

export const FUNNEL_STEPS = ["view", "cta", "checkout"] as const;
export type FunnelStep = (typeof FUNNEL_STEPS)[number];

/**
 * Storefront funnel events, one row per visitor, step and day (deduped by the
 * unique index). The visitor id is a random cookie value, not personal data.
 * Orders are counted from the orders table, so they can't be faked here.
 */
export const events = sqliteTable(
  "events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    storeId: text("store_id").notNull().references(() => stores.id),
    type: text("type", { enum: FUNNEL_STEPS }).notNull(),
    visitorId: text("visitor_id").notNull(),
    day: text("day").notNull(), // YYYY-MM-DD (UTC)
    abTestId: text("ab_test_id"),
    abArm: text("ab_arm", { enum: ["a", "b"] }),
    utmSource: text("utm_source"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("events_dedupe_uq").on(t.storeId, t.visitorId, t.type, t.day), index("events_store_idx").on(t.storeId, t.createdAt), index("events_ab_idx").on(t.abTestId, t.createdAt)],
);

/** Signed outbound webhook deliveries, retried with backoff. */
export const webhookDeliveries = sqliteTable(
  "webhook_deliveries",
  {
    id: text("id").primaryKey(),
    storeId: text("store_id").notNull().references(() => stores.id),
    event: text("event").notNull(),
    url: text("url").notNull(),
    payload: text("payload").notNull(),
    status: text("status", { enum: ["pending", "delivered", "failed"] }).notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: integer("next_attempt_at", { mode: "timestamp_ms" }),
    responseStatus: integer("response_status"),
    lastError: text("last_error"),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().default(sql`0`).$defaultFn(() => new Date()),
  },
  (t) => [index("webhook_store_idx").on(t.storeId, t.createdAt), index("webhook_due_idx").on(t.status, t.nextAttemptAt)],
);

export type AdPlatform = "meta" | "tiktok" | "snap";

/** Access tokens for sending orders to ad platforms from the server. Sealed like platform tokens. */
export const adTokens = sqliteTable(
  "ad_tokens",
  {
    merchantId: text("merchant_id").notNull(),
    platform: text("platform", { enum: ["meta", "tiktok", "snap"] }).notNull(),
    pixelId: text("pixel_id").notNull(),
    token: text("token").notNull(),
    lastOkAt: integer("last_ok_at", { mode: "timestamp_ms" }),
    lastError: text("last_error"),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.merchantId, t.platform, t.pixelId] })],
);

/** Orders waiting to go to an ad platform. The payload is wiped once sent or given up. */
export const adEvents = sqliteTable(
  "ad_events",
  {
    id: text("id").primaryKey(),
    merchantId: text("merchant_id").notNull(),
    orderId: text("order_id").notNull().references(() => orders.id),
    platform: text("platform", { enum: ["meta", "tiktok", "snap"] }).notNull(),
    pixelId: text("pixel_id").notNull(),
    payload: text("payload", { mode: "json" }).$type<Record<string, unknown>>(),
    status: text("status", { enum: ["pending", "sent", "failed"] }).notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: integer("next_attempt_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("ad_events_order_uq").on(t.orderId, t.platform), index("ad_events_due_idx").on(t.status, t.nextAttemptAt)],
);
export type AdEventRow = typeof adEvents.$inferSelect;

/** Custom domains. Only verified ones (DNS TXT token) are served. */
export const domains = sqliteTable(
  "domains",
  {
    domain: text("domain").primaryKey(), // lower-case host, no port
    storeId: text("store_id").notNull().references(() => stores.id),
    token: text("token").notNull(),
    verifiedAt: integer("verified_at", { mode: "timestamp_ms" }),
    lastCheckAt: integer("last_check_at", { mode: "timestamp_ms" }),
    lastCheckError: text("last_check_error"),
    createdAt: createdAt(),
  },
  (t) => [index("domains_store_idx").on(t.storeId)],
);

export type EventRow = typeof events.$inferSelect;
export type WebhookDeliveryRow = typeof webhookDeliveries.$inferSelect;
export type DomainRow = typeof domains.$inferSelect;

/**
 * Phase 6: a merchant's connection to Shopify, Salla or Zid. Tokens are
 * sealed with AES-256-GCM (see lib/integrations/crypto.ts), never stored plain.
 * mode "sandbox" = no app credentials on this server; a built-in sample catalog.
 */
export const integrations = sqliteTable(
  "integrations",
  {
    id: text("id").primaryKey(),
    merchantId: text("merchant_id").notNull(),
    platform: text("platform", { enum: PLATFORMS }).notNull(),
    mode: text("mode", { enum: ["live", "sandbox"] }).notNull(),
    /** Shopify: shop.myshopify.com. Salla/Zid: the store id. */
    shop: text("shop").notNull(),
    shopName: text("shop_name").notNull().default(""),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    /** Zid only: the second token (sent as the Bearer). */
    extraToken: text("extra_token"),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
    scope: text("scope"),
    settings: text("settings", { mode: "json" }).$type<IntegrationSettings>().notNull().default(sql`'{}'`),
    status: text("status", { enum: ["connected", "needs_reconnect", "uninstalled"] }).notNull().default("connected"),
    lastError: text("last_error"),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().default(sql`0`).$defaultFn(() => new Date()),
  },
  (t) => [uniqueIndex("integrations_shop_uq").on(t.merchantId, t.platform, t.shop), index("integrations_merchant_idx").on(t.merchantId)],
);
export type IntegrationRow = typeof integrations.$inferSelect;

/** Platform ids an order needs that can't be guessed (entered once on /integrations). */
export type IntegrationSettings = {
  /** Salla: shipping company id and country id for created orders. */
  sallaCourierId?: string;
  sallaCountryId?: string;
  /** Zid: the store's cash-on-delivery payment method id and shipping method id. */
  zidPaymentMethodId?: string;
  zidShippingMethodId?: string;
};

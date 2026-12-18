import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { StoreBlueprint } from "@/lib/blueprint/schema";
import type { StudioResult } from "@/lib/studio/schema";

const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`);

export const stores = sqliteTable(
  "stores",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull(),
    /** Single demo merchant in Phase 1; real tenancy comes with auth. */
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
  },
  (t) => [uniqueIndex("stores_slug_uq").on(t.slug), index("stores_merchant_idx").on(t.merchantId)],
);

export type OrderFlags = string[];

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
    tierId: text("tier_id"),
    variantId: text("variant_id"),
    qty: integer("qty").notNull(),
    currency: text("currency").notNull(),
    unitPrice: integer("unit_price").notNull(),
    subtotal: integer("subtotal").notNull(),
    discount: integer("discount").notNull(),
    shipping: integer("shipping").notNull(),
    total: integer("total").notNull(),
    flags: text("flags", { mode: "json" }).$type<OrderFlags>().notNull().default(sql`'[]'`),
    locale: text("locale").notNull(),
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

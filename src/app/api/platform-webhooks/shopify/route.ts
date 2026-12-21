import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { integrations } from "@/lib/db/schema";
import { json, problem } from "@/lib/http/json";
import { appCredentials } from "@/lib/integrations";
import { normalizeShop, verifyShopifyWebhook } from "@/lib/integrations/shopify";

/**
 * Shopify app webhooks: app/uninstalled plus the three privacy topics every
 * public app must answer. Point all four at this URL in the app's settings.
 * We keep no Shopify customer records (orders live in our own DB), so the
 * customer topics only need a 200; shop/redact deletes the connection.
 */
export async function POST(req: Request) {
  const creds = appCredentials("shopify");
  if (!creds) return problem(404, "not_configured");
  const raw = await req.text();
  if (raw.length > 200_000) return problem(413, "payload_too_large");
  if (!verifyShopifyWebhook(raw, req.headers.get("x-shopify-hmac-sha256"), creds.secret)) return problem(401, "bad_signature");
  const topic = req.headers.get("x-shopify-topic") ?? "";
  const shop = normalizeShop(req.headers.get("x-shopify-shop-domain") ?? "");
  if (!shop) return json({ ok: true });
  const db = getDb();
  const match = and(eq(integrations.platform, "shopify"), eq(integrations.shop, shop));
  if (topic === "app/uninstalled") {
    db.update(integrations)
      .set({ status: "uninstalled", accessToken: null, refreshToken: null, lastError: "app_uninstalled", updatedAt: new Date() })
      .where(match)
      .run();
  } else if (topic === "shop/redact") {
    db.delete(integrations).where(match).run();
  }
  return json({ ok: true });
}

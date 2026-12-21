import { eq } from "drizzle-orm";
import { z } from "zod";
import { merchantOr401 } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { stores, type ExternalVariantRef, type PlatformLink } from "@/lib/db/schema";
import { rateLimit } from "@/lib/guard/rate-limit";
import { json, problem, readJson } from "@/lib/http/json";
import { getAdapter } from "@/lib/integrations";
import { platformProblem } from "@/lib/integrations/http";
import { credentialsFor, getOwnedIntegration, publicIntegration } from "@/lib/integrations/repo";
import { getOwnedStore } from "@/lib/stores/repo";

/** The store's platform link, plus the linked product's variants for the mapping UI. */
export async function GET(req: Request, ctx: RouteContext<"/api/stores/[id]/link">) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const db = getDb();
  const store = getOwnedStore(db, (await ctx.params).id, auth.merchant.id);
  if (!store) return problem(404, "not_found");
  const link = store.platformLink ?? null;
  const integ = link ? getOwnedIntegration(db, link.integrationId, auth.merchant.id) : undefined;
  if (!link || !integ) return json({ link, integration: null, product: null });
  const rl = rateLimit("platform", auth.merchant.id);
  if (!rl.ok) return json({ link, integration: publicIntegration(integ), product: null, error: "rate_limited" });
  try {
    const product = await getAdapter(integ.platform, integ.mode).getProduct(await credentialsFor(db, integ), link.productId);
    return json({ link, integration: publicIntegration(integ), product });
  } catch (e) {
    const res = platformProblem(e);
    return json({ link, integration: publicIntegration(integ), product: null, error: (await res.json()).error });
  }
}

const key = z.string().min(1).max(40);
const Body = z.object({
  integrationId: z.string().min(1).max(40),
  productId: z.string().min(1).max(80),
  /** Our variant id or "_default" -> platform variant id. */
  variantMap: z.record(key, z.string().min(1).max(80)),
  /** Bundle tier id -> platform variant id ("Pack of 3"). Optional. */
  tierMap: z.record(key, z.string().min(1).max(80)).default({}),
  syncOrders: z.boolean(),
});

/**
 * Link (or re-map) this store to a platform product. Every variant id is
 * checked against the product as the platform returns it now, so a mapping
 * can't point at another product's variant.
 */
export async function PUT(req: Request, ctx: RouteContext<"/api/stores/[id]/link">) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const rl = rateLimit("platform", auth.merchant.id);
  if (!rl.ok) return problem(429, "rate_limited", { retryAfterSec: rl.retryAfterSec });
  const db = getDb();
  const store = getOwnedStore(db, (await ctx.params).id, auth.merchant.id);
  if (!store) return problem(404, "not_found");
  const body = await readJson(req, Body, 8000);
  if (!body.ok) return body.res;
  const b = body.data;
  const integ = getOwnedIntegration(db, b.integrationId, auth.merchant.id);
  if (!integ) return problem(404, "integration_not_found");

  let product;
  try {
    product = await getAdapter(integ.platform, integ.mode).getProduct(await credentialsFor(db, integ), b.productId);
  } catch (e) {
    return platformProblem(e);
  }
  if (!product) return problem(404, "product_not_found");
  const byId = new Map(product.variants.map((v) => [v.id, v]));
  const ref = (vid: string): ExternalVariantRef | null => {
    const v = byId.get(vid);
    return v ? { id: v.id, sku: v.sku, title: v.title || undefined } : null;
  };
  const ourVariants = new Set(["_default", ...store.draft.product.variants.map((v) => v.id)]);
  const tiers = new Set(store.draft.bundles.tiers.map((t) => t.id));

  const variantMap: PlatformLink["variantMap"] = {};
  for (const [k, v] of Object.entries(b.variantMap)) {
    if (!ourVariants.has(k)) return problem(422, "unknown_store_variant", { key: k });
    const r = ref(v);
    if (!r) return problem(422, "unknown_platform_variant", { key: k });
    variantMap[k] = r;
  }
  if (!variantMap._default) return problem(422, "default_variant_required");
  const tierMap: PlatformLink["tierMap"] = {};
  for (const [k, v] of Object.entries(b.tierMap)) {
    if (!tiers.has(k)) return problem(422, "unknown_tier", { key: k });
    const r = ref(v);
    if (!r) return problem(422, "unknown_platform_variant", { key: k });
    tierMap[k] = r;
  }
  const link: PlatformLink = {
    integrationId: integ.id,
    productId: product.id,
    productTitle: product.title.slice(0, 120),
    variantMap,
    tierMap,
    syncOrders: b.syncOrders,
  };
  db.update(stores).set({ platformLink: link, updatedAt: new Date() }).where(eq(stores.id, store.id)).run();
  return json({ link });
}

/** Unlink: orders stop syncing. The platform product is untouched. */
export async function DELETE(req: Request, ctx: RouteContext<"/api/stores/[id]/link">) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const db = getDb();
  const store = getOwnedStore(db, (await ctx.params).id, auth.merchant.id);
  if (!store) return problem(404, "not_found");
  db.update(stores).set({ platformLink: null, updatedAt: new Date() }).where(eq(stores.id, store.id)).run();
  return json({ ok: true });
}

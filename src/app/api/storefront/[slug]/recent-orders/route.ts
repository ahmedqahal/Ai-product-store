import { connection } from "next/server";
import { getDb } from "@/lib/db/client";
import { clientIp, rateLimit } from "@/lib/guard/rate-limit";
import { json, problem } from "@/lib/http/json";
import { recentOrdersForToast } from "@/lib/orders/service";
import { getStoreBySlug } from "@/lib/stores/repo";

/** Real recent orders (city + minutes ago) for the storefront toast. Empty unless the merchant turned it on. */
export async function GET(req: Request, ctx: RouteContext<"/api/storefront/[slug]/recent-orders">) {
  await connection();
  const rl = rateLimit("upload", `toast:${clientIp(req.headers)}`);
  if (!rl.ok) return problem(429, "rate_limited");
  const { slug } = await ctx.params;
  const db = getDb();
  const store = getStoreBySlug(db, slug);
  if (!store?.published) return problem(404, "not_found");
  const items = store.published.offers.recentOrderToast.enabled ? recentOrdersForToast(db, store.id) : [];
  return json({ items }, { headers: { "cache-control": "private, max-age=60" } });
}

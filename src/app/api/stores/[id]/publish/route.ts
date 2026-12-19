import { merchantOr401 } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { json, problem } from "@/lib/http/json";
import { getOwnedStore, publishStore } from "@/lib/stores/repo";

export async function POST(req: Request, ctx: RouteContext<"/api/stores/[id]/publish">) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const { id } = await ctx.params;
  const db = getDb();
  const store = getOwnedStore(db, id, auth.merchant.id) && publishStore(db, id);
  if (!store) return problem(404, "not_found");
  return json({ slug: store.slug, url: `/s/${store.slug}`, publishedAt: store.publishedAt });
}

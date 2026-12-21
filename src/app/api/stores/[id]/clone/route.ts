import { merchantOr401 } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { json, problem } from "@/lib/http/json";
import { cloneStore, getOwnedStore } from "@/lib/stores/repo";

/** Duplicate a store (e.g. as the B version of an A/B test). The copy starts unpublished. */
export async function POST(req: Request, ctx: RouteContext<"/api/stores/[id]/clone">) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const { id } = await ctx.params;
  const db = getDb();
  const source = getOwnedStore(db, id, auth.merchant.id);
  if (!source) return problem(404, "not_found");
  const copy = cloneStore(db, source, auth.merchant.id);
  return json({ storeId: copy.id, slug: copy.slug }, 201);
}

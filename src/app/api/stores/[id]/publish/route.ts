import { getDb } from "@/lib/db/client";
import { json, problem } from "@/lib/http/json";
import { publishStore } from "@/lib/stores/repo";

export async function POST(_req: Request, ctx: RouteContext<"/api/stores/[id]/publish">) {
  const { id } = await ctx.params;
  const store = publishStore(getDb(), id);
  if (!store) return problem(404, "not_found");
  return json({ slug: store.slug, url: `/s/${store.slug}`, publishedAt: store.publishedAt });
}

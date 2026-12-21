import { merchantOr401 } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { rateLimit } from "@/lib/guard/rate-limit";
import { json, problem } from "@/lib/http/json";
import { getAdapter } from "@/lib/integrations";
import { credentialsFor, getOwnedIntegration } from "@/lib/integrations/repo";
import { platformProblem } from "@/lib/integrations/http";

/** Browse the connected store's products (?q= search, ?cursor= next page). */
export async function GET(req: Request, ctx: RouteContext<"/api/integrations/[id]/products">) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const rl = rateLimit("platform", auth.merchant.id);
  if (!rl.ok) return problem(429, "rate_limited", { retryAfterSec: rl.retryAfterSec });
  const db = getDb();
  const row = getOwnedIntegration(db, (await ctx.params).id, auth.merchant.id);
  if (!row) return problem(404, "not_found");
  const sp = new URL(req.url).searchParams;
  const query = (sp.get("q") ?? "").trim().slice(0, 80) || undefined;
  const cursor = (sp.get("cursor") ?? "").slice(0, 200) || undefined;
  try {
    const page = await getAdapter(row.platform, row.mode).listProducts(await credentialsFor(db, row), { query, cursor });
    return json(page);
  } catch (e) {
    return platformProblem(e);
  }
}

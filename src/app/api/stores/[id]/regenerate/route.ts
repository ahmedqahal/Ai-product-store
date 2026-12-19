import { merchantOr401 } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { clientIp, rateLimit } from "@/lib/guard/rate-limit";
import { json, problem } from "@/lib/http/json";
import { regenerateCopy } from "@/lib/stores/generate";
import { getOwnedStore, updateDraft } from "@/lib/stores/repo";

export async function POST(req: Request, ctx: RouteContext<"/api/stores/[id]/regenerate">) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const rl = rateLimit("generate", clientIp(req.headers));
  if (!rl.ok) return problem(429, "rate_limited", { retryAfterSec: rl.retryAfterSec });
  const { id } = await ctx.params;
  const db = getDb();
  const store = getOwnedStore(db, id, auth.merchant.id);
  if (!store) return problem(404, "not_found");
  const out = await regenerateCopy(store.draft);
  const saved = updateDraft(db, id, out.draft);
  if ("error" in saved) return problem(500, "save_failed");
  return json({ draft: saved.draft, provider: out.provider, aiStatus: out.aiStatus });
}

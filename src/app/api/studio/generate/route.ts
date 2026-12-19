import { merchantOr401 } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { clientIp, rateLimit } from "@/lib/guard/rate-limit";
import { json, problem, readJson } from "@/lib/http/json";
import { generateStudio } from "@/lib/studio/generate";
import { StudioRequest } from "@/lib/studio/schema";
import { getOwnedStore, saveStudio } from "@/lib/stores/repo";

/** Ad-Hook & Listing Studio: hooks, UGC scripts, listing copy and FAQs for a store's draft. */
export async function POST(req: Request) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const rl = rateLimit("studio", clientIp(req.headers));
  if (!rl.ok) return problem(429, "rate_limited", { retryAfterSec: rl.retryAfterSec });
  const body = await readJson(req, StudioRequest, 1_000);
  if (!body.ok) return body.res;

  const db = getDb();
  const store = getOwnedStore(db, body.data.storeId, auth.merchant.id);
  if (!store) return problem(404, "not_found");
  const result = await generateStudio(store.draft, body.data.tone);
  saveStudio(db, store.id, result);
  return json(result);
}

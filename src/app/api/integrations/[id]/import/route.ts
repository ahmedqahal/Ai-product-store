import { z } from "zod";
import { merchantOr401 } from "@/lib/auth/session";
import { LayoutMode, Locale } from "@/lib/blueprint/schema";
import { getDb } from "@/lib/db/client";
import { rateLimit } from "@/lib/guard/rate-limit";
import { json, problem, readJson } from "@/lib/http/json";
import { importProduct } from "@/lib/integrations/import";
import { getOwnedIntegration } from "@/lib/integrations/repo";
import { platformProblem } from "@/lib/integrations/http";

const Body = z.object({ productId: z.string().min(1).max(80), locale: Locale, layoutMode: LayoutMode });

/** Product pick: make a new draft store from one platform product, linked back to it. */
export async function POST(req: Request, ctx: RouteContext<"/api/integrations/[id]/import">) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  // Same budget as /create: this runs the AI writer.
  const rl = rateLimit("generate", auth.merchant.id);
  if (!rl.ok) return problem(429, "rate_limited", { retryAfterSec: rl.retryAfterSec });
  const db = getDb();
  const row = getOwnedIntegration(db, (await ctx.params).id, auth.merchant.id);
  if (!row) return problem(404, "not_found");
  const body = await readJson(req, Body, 1000);
  if (!body.ok) return body.res;
  try {
    const out = await importProduct(db, row, body.data.productId, body.data);
    return out.ok ? json(out, 201) : problem(out.status, out.error);
  } catch (e) {
    return platformProblem(e);
  }
}

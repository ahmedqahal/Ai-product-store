import { connection } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { FUNNEL_STEPS } from "@/lib/db/schema";
import { recordEvent } from "@/lib/growth/funnel";
import { verifyAttribution } from "@/lib/growth/storefront";
import { clientIp, rateLimit } from "@/lib/guard/rate-limit";
import { json, problem, readJson } from "@/lib/http/json";
import { getStoreBySlug } from "@/lib/stores/repo";

const Body = z.object({
  type: z.enum(FUNNEL_STEPS),
  visitorId: z.string().max(40),
  abTestId: z.string().max(40).nullish(),
  utmSource: z.string().max(60).nullish(),
});

/** Storefront funnel beacon. Anonymous: a random visitor id, never a name or phone. */
export async function POST(req: Request, ctx: RouteContext<"/api/storefront/[slug]/events">) {
  await connection();
  const rl = rateLimit("events", clientIp(req.headers));
  if (!rl.ok) return problem(429, "rate_limited", { retryAfterSec: rl.retryAfterSec });
  const body = await readJson(req, Body, 1_000);
  if (!body.ok) return body.res;
  const { slug } = await ctx.params;
  const db = getDb();
  const store = getStoreBySlug(db, slug);
  if (!store?.published) return problem(404, "not_found");
  const attr = verifyAttribution(db, store, body.data);
  if (!attr.visitorId) return problem(400, "invalid_visitor");
  const counted = recordEvent(db, store.id, body.data.type, { ...attr, visitorId: attr.visitorId });
  return json({ counted }, 202);
}

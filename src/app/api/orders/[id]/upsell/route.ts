import { after } from "next/server";
import { deliverDue, notifyOrder, startRetryTimer } from "@/lib/growth/webhooks";
import { getDb } from "@/lib/db/client";
import { clientIp, rateLimit } from "@/lib/guard/rate-limit";
import { json, problem } from "@/lib/http/json";
import { addUpsell } from "@/lib/orders/service";

/** Receipt upsell: add one more unit at the store's discount (pending COD orders only). */
export async function POST(req: Request, ctx: RouteContext<"/api/orders/[id]/upsell">) {
  const rl = rateLimit("checkout", clientIp(req.headers));
  if (!rl.ok) return problem(429, "rate_limited", { retryAfterSec: rl.retryAfterSec });
  const { id } = await ctx.params;
  const out = addUpsell(getDb(), id);
  if ("error" in out) return problem(out.error === "not_found" ? 404 : 409, out.error);
  const db = getDb();
  if (notifyOrder(db, out.storeId, "order.updated", out)) {
    startRetryTimer(getDb);
    after(() => deliverDue(db).catch((e) => console.error("[webhooks]", e)));
  }
  return json({ qty: out.qty, total: out.total });
}

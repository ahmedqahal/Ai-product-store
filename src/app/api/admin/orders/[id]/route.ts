import { after } from "next/server";
import { deliverDue, notifyOrder, startRetryTimer } from "@/lib/growth/webhooks";
import { z } from "zod";
import { merchantOr401 } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { json, problem, readJson } from "@/lib/http/json";
import { TRIAGE_ACTIONS, triageOrder } from "@/lib/orders/service";

const Body = z.object({ action: z.enum(TRIAGE_ACTIONS) });

/** Merchant triage: confirm / hold / cancel a COD order before shipping. */
export async function POST(req: Request, ctx: RouteContext<"/api/admin/orders/[id]">) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const { id } = await ctx.params;
  const body = await readJson(req, Body, 500);
  if (!body.ok) return body.res;
  const out = triageOrder(getDb(), id, body.data.action, auth.merchant.id);
  if ("error" in out) return problem(out.error === "not_found" ? 404 : 409, out.error);
  const db = getDb();
  if (notifyOrder(db, out.storeId, "order.updated", out)) {
    startRetryTimer(getDb);
    after(() => deliverDue(db).catch((e) => console.error("[webhooks]", e)));
  }
  return json({ id: out.id, status: out.status, confirmationStatus: out.confirmationStatus });
}

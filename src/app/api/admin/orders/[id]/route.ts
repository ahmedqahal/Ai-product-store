import { after } from "next/server";
import { deliverDue, notifyOrder, startRetryTimer } from "@/lib/growth/webhooks";
import { z } from "zod";
import { merchantOr401 } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { json, problem, readJson } from "@/lib/http/json";
import { TRIAGE_ACTIONS, setNationalAddress, triageOrder } from "@/lib/orders/service";
import { getStore } from "@/lib/stores/repo";
import { syncOrder, wantsSync } from "@/lib/integrations/sync";

const Body = z.union([
  z.object({ action: z.enum(TRIAGE_ACTIONS), trackingNumber: z.string().trim().max(60).optional() }),
  z.object({ action: z.literal("national_address"), value: z.string().max(20) }),
]);

/** Move an order along (confirm, hold, cancel, ship, deliver, return, undo) or fill in its national address. */
export async function POST(req: Request, ctx: RouteContext<"/api/admin/orders/[id]">) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const { id } = await ctx.params;
  const body = await readJson(req, Body, 500);
  if (!body.ok) return body.res;
  const out =
    body.data.action === "national_address"
      ? setNationalAddress(getDb(), id, body.data.value, auth.merchant.id)
      : triageOrder(getDb(), id, body.data.action, auth.merchant.id, { trackingNumber: body.data.trackingNumber });
  if ("error" in out) return problem(out.error === "not_found" ? 404 : out.error === "invalid_national_address" ? 422 : 409, out.error);
  const db = getDb();
  if (notifyOrder(db, out.storeId, "order.updated", out)) {
    startRetryTimer(getDb);
    after(() => deliverDue(db).catch((e) => console.error("[webhooks]", e)));
  }
  // Phase 6: a confirmed COD order is copied to the linked Shopify/Salla/Zid store for fulfilment.
  const store = getStore(db, out.storeId);
  const sync = body.data.action === "confirm" && out.syncStatus !== "synced" && store && wantsSync(store);
  if (sync) after(() => syncOrder(db, out.id).catch((e) => console.error("[integrations] sync", e)));
  return json({ id: out.id, status: out.status, confirmationStatus: out.confirmationStatus, nationalAddress: out.nationalAddress, trackingNumber: out.trackingNumber, syncing: Boolean(sync) });
}

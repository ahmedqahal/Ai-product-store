import { z } from "zod";
import { merchantOr401 } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { json, problem, readJson } from "@/lib/http/json";
import { disconnect, getOwnedIntegration, publicIntegration, updateSettings } from "@/lib/integrations/repo";

const id = z.union([z.literal(""), z.string().trim().regex(/^[A-Za-z0-9_-]{1,40}$/)]).optional();
const Settings = z.object({ sallaCourierId: id, sallaCountryId: id, zidPaymentMethodId: id, zidShippingMethodId: id });

/** Save the platform ids an order needs (Salla courier/country, Zid payment/shipping method). */
export async function PATCH(req: Request, ctx: RouteContext<"/api/integrations/[id]">) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const db = getDb();
  const row = getOwnedIntegration(db, (await ctx.params).id, auth.merchant.id);
  if (!row) return problem(404, "not_found");
  const body = await readJson(req, Settings, 2000);
  if (!body.ok) return body.res;
  const clean = Object.fromEntries(Object.entries({ ...row.settings, ...body.data }).filter(([, v]) => v));
  return json(publicIntegration(updateSettings(db, row.id, clean)));
}

/** Disconnect: tokens are deleted. Linked stores keep their mapping and stop syncing until reconnected. */
export async function DELETE(req: Request, ctx: RouteContext<"/api/integrations/[id]">) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const db = getDb();
  const row = getOwnedIntegration(db, (await ctx.params).id, auth.merchant.id);
  if (!row) return problem(404, "not_found");
  disconnect(db, row.id);
  return json({ ok: true });
}

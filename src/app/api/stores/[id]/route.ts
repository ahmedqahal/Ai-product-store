import { merchantOr401 } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { json, problem } from "@/lib/http/json";
import { getOwnedStore, updateDraft } from "@/lib/stores/repo";

export async function GET(req: Request, ctx: RouteContext<"/api/stores/[id]">) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const { id } = await ctx.params;
  const store = getOwnedStore(getDb(), id, auth.merchant.id);
  if (!store) return problem(404, "not_found");
  const { webhookSecret: _secret, ...safe } = store; // the secret is only shown in the Growth tab
  void _secret;
  return json(safe);
}

export async function PATCH(req: Request, ctx: RouteContext<"/api/stores/[id]">) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const { id } = await ctx.params;
  const db = getDb();
  if (!getOwnedStore(db, id, auth.merchant.id)) return problem(404, "not_found");
  let body: { draft?: unknown };
  try {
    const text = await req.text();
    if (text.length > 256_000) return problem(413, "payload_too_large");
    body = JSON.parse(text);
  } catch {
    return problem(400, "invalid_json");
  }
  // An A/B variant must be another store of the same merchant.
  const variantId = (body.draft as { growth?: { abTest?: { variantStoreId?: unknown } } } | undefined)?.growth?.abTest?.variantStoreId;
  if (typeof variantId === "string" && variantId && (variantId === id || !getOwnedStore(db, variantId, auth.merchant.id))) {
    return problem(400, "validation_failed", { message: "growth.abTest.variantStoreId: not one of your other stores" });
  }
  const result = updateDraft(db, id, body.draft);
  if ("error" in result) return result.error === "not_found" ? problem(404, "not_found") : problem(400, "validation_failed", { message: result.error });
  return json({ updatedAt: result.updatedAt });
}

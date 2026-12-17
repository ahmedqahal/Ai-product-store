import { getDb } from "@/lib/db/client";
import { json, problem } from "@/lib/http/json";
import { getStore, updateDraft } from "@/lib/stores/repo";

export async function GET(_req: Request, ctx: RouteContext<"/api/stores/[id]">) {
  const { id } = await ctx.params;
  const store = getStore(getDb(), id);
  if (!store) return problem(404, "not_found");
  return json(store);
}

export async function PATCH(req: Request, ctx: RouteContext<"/api/stores/[id]">) {
  const { id } = await ctx.params;
  let body: { draft?: unknown };
  try {
    const text = await req.text();
    if (text.length > 256_000) return problem(413, "payload_too_large");
    body = JSON.parse(text);
  } catch {
    return problem(400, "invalid_json");
  }
  const result = updateDraft(getDb(), id, body.draft);
  if ("error" in result) return result.error === "not_found" ? problem(404, "not_found") : problem(400, "validation_failed", { message: result.error });
  return json({ updatedAt: result.updatedAt });
}

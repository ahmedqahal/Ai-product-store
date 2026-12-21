import { z } from "zod";
import { merchantOr401 } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { rateLimit } from "@/lib/guard/rate-limit";
import { json, problem, readJson } from "@/lib/http/json";
import { SCENES } from "@/lib/media/scenes";
import { enhanceStoredImage, sceneFromStoredImage } from "@/lib/media/service";
import { getOwnedStore } from "@/lib/stores/repo";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("enhance"), url: z.string().max(200) }),
  z.object({ action: z.literal("scene"), url: z.string().max(200), scene: z.enum(SCENES) }),
]);

/**
 * Photo tools for one store: enhance a photo, or place it in a studio scene.
 * Only photos already in this merchant's store can be processed. Returns the
 * new image URL; the editor saves it into the draft.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/stores/[id]/media">) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const { id } = await ctx.params;
  const db = getDb();
  const store = getOwnedStore(db, id, auth.merchant.id);
  if (!store) return problem(404, "not_found");

  const body = await readJson(req, Body, 2_000);
  if (!body.ok) return body.res;
  const { url } = body.data;
  const known = store.draft.product.images.some((img) => img.url === url || img.enhancedUrl === url);
  if (!known) return problem(422, "image_not_in_store");

  const rl = rateLimit("enhance", auth.merchant.id);
  if (!rl.ok) return problem(429, "rate_limited", { retryAfterSec: rl.retryAfterSec });

  const out =
    body.data.action === "enhance"
      ? await enhanceStoredImage(url)
      : await sceneFromStoredImage(url, body.data.scene, store.draft.theme.primary);
  if ("error" in out) return problem(out.error === "processing_failed" ? 500 : 422, out.error);
  return json(out, 201);
}

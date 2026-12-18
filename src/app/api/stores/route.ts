import { merchantOr401 } from "@/lib/auth/session";
import { GenerateInput } from "@/lib/ai/types";
import { getDb } from "@/lib/db/client";
import { clientIp, rateLimit } from "@/lib/guard/rate-limit";
import { json, problem, readJson } from "@/lib/http/json";
import { generateStore } from "@/lib/stores/generate";

export async function POST(req: Request) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const rl = rateLimit("generate", clientIp(req.headers));
  if (!rl.ok) return problem(429, "rate_limited", { retryAfterSec: rl.retryAfterSec });

  const body = await readJson(req, GenerateInput);
  if (!body.ok) return body.res;
  const input = body.data;
  if (!input.product.name && !input.product.description && !input.product.url && input.imageUrls.length === 0) {
    return problem(400, "need_input");
  }
  const out = await generateStore(getDb(), input, auth.merchant.id);
  return json(out, 201);
}

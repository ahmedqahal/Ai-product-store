import { merchantOr401 } from "@/lib/auth/session";
import { rateLimit } from "@/lib/guard/rate-limit";
import { json, problem } from "@/lib/http/json";
import { MAX_UPLOAD_BYTES, saveImage } from "@/lib/media/uploads";

export async function POST(req: Request) {
  const auth = await merchantOr401(req);
  if ("res" in auth) return auth.res;
  const rl = rateLimit("upload", auth.merchant.id);
  if (!rl.ok) return problem(429, "rate_limited", { retryAfterSec: rl.retryAfterSec });

  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_UPLOAD_BYTES + 64_000) return problem(413, "too_large");

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return problem(400, "missing_file");
  const saved = await saveImage(new Uint8Array(await file.arrayBuffer()));
  if ("error" in saved) return problem(saved.error === "too_large" ? 413 : 415, saved.error);
  return json({ url: saved.url }, 201);
}

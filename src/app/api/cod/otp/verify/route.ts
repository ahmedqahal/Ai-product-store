import { z } from "zod";
import { verifyOtp } from "@/lib/cod-shield/otp";
import { getDb } from "@/lib/db/client";
import { clientIp, rateLimit } from "@/lib/guard/rate-limit";
import { json, problem, readJson } from "@/lib/http/json";

const Body = z.object({ challengeId: z.string().min(1).max(40), code: z.string().trim().min(4).max(12) });

export async function POST(req: Request) {
  const rl = rateLimit("checkout", `otpv:${clientIp(req.headers)}`);
  if (!rl.ok) return problem(429, "rate_limited", { retryAfterSec: rl.retryAfterSec });
  const body = await readJson(req, Body, 1_000);
  if (!body.ok) return body.res;
  const result = verifyOtp(getDb(), body.data.challengeId, body.data.code);
  if (!result.ok) return problem(result.reason === "not_found" ? 404 : 422, result.reason);
  return json({ verified: true });
}

import { z } from "zod";
import { CURRENCY_COUNTRY } from "@/lib/cod-shield/score";
import { startOtp } from "@/lib/cod-shield/otp";
import { getDb } from "@/lib/db/client";
import { clientIp, rateLimit } from "@/lib/guard/rate-limit";
import { json, problem, readJson } from "@/lib/http/json";
import { normalizePhone } from "@/lib/orders/phone";
import { getStoreBySlug } from "@/lib/stores/repo";

const Body = z.object({ slug: z.string().min(1).max(80), phone: z.string().trim().min(6).max(24) });

/** Send a COD verification code. Limited per IP and per phone number. */
export async function POST(req: Request) {
  const body = await readJson(req, Body, 2_000);
  if (!body.ok) return body.res;

  const db = getDb();
  const store = getStoreBySlug(db, body.data.slug);
  const bp = store?.published;
  if (!store || !bp) return problem(404, "store_not_found");
  if (!bp.checkout.codOtp.enabled) return problem(422, "otp_disabled");

  const phone = normalizePhone(body.data.phone, CURRENCY_COUNTRY[bp.product.currency] ?? "SA");
  if (!phone.ok) return problem(422, "invalid_phone");

  for (const id of [clientIp(req.headers), phone.e164]) {
    const rl = rateLimit("otp", id);
    if (!rl.ok) return problem(429, "rate_limited", { retryAfterSec: rl.retryAfterSec });
  }

  try {
    const out = await startOtp(db, { storeId: store.id, phone: phone.e164, channel: bp.checkout.codOtp.channel, locale: bp.locale });
    return json({ challengeId: out.challengeId, expiresAt: out.expiresAt, demoCode: out.demoCode }, 201);
  } catch (e) {
    console.error("[otp] send failed:", e instanceof Error ? e.message : e);
    return problem(502, "otp_send_failed");
  }
}

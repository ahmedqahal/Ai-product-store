import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { and, eq, gte } from "drizzle-orm";
import { customAlphabet } from "nanoid";
import type { Db } from "@/lib/db/client";
import { otpChallenges, type OtpChallengeRow } from "@/lib/db/schema";

/**
 * COD phone verification (OTP).
 *
 * The code is generated here, only its HMAC is stored, and it is delivered
 * by an `OtpSender`. With no provider configured the mock sender is used and
 * the code is returned to the storefront as `demoCode` so the flow can be
 * tested end to end. Never enable demo mode on a live store.
 */

export const OTP_TTL_MS = 5 * 60_000;
export const OTP_MAX_ATTEMPTS = 5;
/** A verified code must be used for an order within this window. */
export const OTP_USE_WITHIN_MS = 15 * 60_000;

const challengeId = customAlphabet("0123456789abcdefghijklmnopqrstuvwxyz", 16);

export interface OtpSender {
  readonly name: string;
  /** True for mock/sandbox: the code may be shown on screen. */
  readonly demo: boolean;
  send(to: string, code: string, channel: "sms" | "whatsapp", locale: "ar" | "en"): Promise<void>;
}

export class MockOtpSender implements OtpSender {
  readonly name = "mock";
  readonly demo = true;
  async send(to: string, code: string) {
    if (process.env.NODE_ENV !== "production") console.info(`[otp:mock] code ${code} for ${to}`);
  }
}

class LiveOtpSender implements OtpSender {
  readonly demo = false;
  constructor(readonly name: string, private apiKey: string) {}
  async send(): Promise<void> {
    // TODO(live OTP): call the SMS/WhatsApp provider named by COD_OTP_PROVIDER
    // (e.g. Unifonic, Taqnyat, Twilio Verify, WhatsApp Cloud API) with this.apiKey.
    // Until implemented this throws, so a misconfigured live store fails loudly
    // instead of silently skipping verification.
    void this.apiKey;
    throw new Error(`OTP provider "${this.name}" is not implemented yet`);
  }
}

export function getOtpSender(): OtpSender {
  const provider = (process.env.COD_OTP_PROVIDER ?? "mock").toLowerCase();
  const key = process.env.COD_OTP_PROVIDER_API_KEY;
  if (provider === "mock" || !key) return new MockOtpSender();
  return new LiveOtpSender(provider, key);
}

function secret(): string {
  const s = process.env.OTP_SECRET;
  if (!s && process.env.NODE_ENV === "production" && process.env.COD_OTP_PROVIDER && process.env.COD_OTP_PROVIDER !== "mock") {
    throw new Error("OTP_SECRET must be set when a live OTP provider is configured");
  }
  return s || "dev-only-otp-secret";
}

const hashCode = (id: string, code: string) => createHmac("sha256", secret()).update(`${id}:${code}`).digest("hex");

export async function startOtp(
  db: Db,
  args: { storeId: string; phone: string; channel: "sms" | "whatsapp"; locale: "ar" | "en" },
  sender: OtpSender = getOtpSender(),
): Promise<{ challengeId: string; expiresAt: Date; demoCode?: string }> {
  const id = `otp_${challengeId()}`;
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const expiresAt = new Date(Date.now() + OTP_TTL_MS);
  await sender.send(args.phone, code, args.channel, args.locale);
  db.insert(otpChallenges)
    .values({ id, storeId: args.storeId, phone: args.phone, channel: args.channel, codeHash: hashCode(id, code), expiresAt })
    .run();
  return { challengeId: id, expiresAt, ...(sender.demo ? { demoCode: code } : {}) };
}

export type VerifyResult = { ok: true } | { ok: false; reason: "not_found" | "expired" | "too_many_attempts" | "wrong_code" };

export function verifyOtp(db: Db, id: string, code: string): VerifyResult {
  const row = db.select().from(otpChallenges).where(eq(otpChallenges.id, id)).get();
  if (!row || row.consumedAt) return { ok: false, reason: "not_found" };
  if (row.verifiedAt) return { ok: true };
  if (row.expiresAt.getTime() < Date.now()) return { ok: false, reason: "expired" };
  if (row.attempts >= OTP_MAX_ATTEMPTS) return { ok: false, reason: "too_many_attempts" };

  db.update(otpChallenges).set({ attempts: row.attempts + 1 }).where(eq(otpChallenges.id, id)).run();
  const clean = code.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/\D/g, "");
  const a = Buffer.from(hashCode(id, clean), "hex");
  const b = Buffer.from(row.codeHash, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, reason: row.attempts + 1 >= OTP_MAX_ATTEMPTS ? "too_many_attempts" : "wrong_code" };
  }
  db.update(otpChallenges).set({ verifiedAt: new Date() }).where(eq(otpChallenges.id, id)).run();
  return { ok: true };
}

/** A verified, unconsumed challenge for this store + phone, still fresh. */
export function findUsableChallenge(db: Db, id: string, storeId: string, phone: string): OtpChallengeRow | undefined {
  const row = db
    .select()
    .from(otpChallenges)
    .where(and(eq(otpChallenges.id, id), eq(otpChallenges.storeId, storeId), eq(otpChallenges.phone, phone), gte(otpChallenges.createdAt, new Date(Date.now() - OTP_USE_WITHIN_MS))))
    .get();
  if (!row?.verifiedAt || row.consumedAt) return undefined;
  if (row.verifiedAt.getTime() < Date.now() - OTP_USE_WITHIN_MS) return undefined;
  return row;
}

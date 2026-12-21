import { randomBytes } from "node:crypto";
import { PLATFORMS, type Platform } from "@/lib/db/schema";
import { signState, verifyState } from "./crypto";

export const STATE_COOKIE = "op_oauth";
const TTL_MS = 10 * 60_000;

type State = { p: Platform; m: string; n: string; s?: string; exp: number };

/** A fresh nonce for the platform's `state` param, and the signed cookie that remembers it. */
export function newState(platform: Platform, merchantId: string, shop?: string, now = Date.now()) {
  const n = randomBytes(18).toString("base64url");
  const cookie = signState(JSON.stringify({ p: platform, m: merchantId, n, s: shop, exp: now + TTL_MS } satisfies State));
  return { nonce: n, cookie };
}

/** The callback's checks: signed, unexpired, same platform, same merchant, same nonce. */
export function checkState(
  cookie: string | undefined,
  p: { platform: string; merchantId: string; state: string | null },
  now = Date.now(),
): { ok: true; shop?: string } | { ok: false; error: string } {
  const raw = verifyState(cookie);
  if (!raw) return { ok: false, error: "state_missing" };
  let s: State;
  try {
    s = JSON.parse(raw) as State;
  } catch {
    return { ok: false, error: "state_invalid" };
  }
  if (!PLATFORMS.includes(s.p) || s.p !== p.platform) return { ok: false, error: "state_platform" };
  if (s.exp < now) return { ok: false, error: "state_expired" };
  if (s.m !== p.merchantId) return { ok: false, error: "state_merchant" };
  if (!p.state || p.state !== s.n) return { ok: false, error: "state_mismatch" };
  return { ok: true, shop: s.s };
}

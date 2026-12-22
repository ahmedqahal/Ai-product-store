/**
 * Fixed-window rate limiter behind a small interface. The in-memory store is
 * fine for one Node process; swap `RateLimitStore` for Redis/Upstash when
 * running more than one instance.
 */

export interface RateLimitStore {
  hit(key: string, windowMs: number): { count: number; resetAt: number };
}

export class MemoryRateLimitStore implements RateLimitStore {
  private buckets = new Map<string, { count: number; resetAt: number }>();

  hit(key: string, windowMs: number) {
    const now = Date.now();
    const b = this.buckets.get(key);
    if (!b || b.resetAt <= now) {
      const fresh = { count: 1, resetAt: now + windowMs };
      this.buckets.set(key, fresh);
      if (this.buckets.size > 10_000) this.sweep(now);
      return fresh;
    }
    b.count++;
    return b;
  }

  private sweep(now: number) {
    for (const [k, v] of this.buckets) if (v.resetAt <= now) this.buckets.delete(k);
    // Hard cap so a flood of distinct keys can't grow memory without bound: drop the oldest.
    if (this.buckets.size > 50_000) {
      let drop = this.buckets.size - 40_000;
      for (const k of this.buckets.keys()) {
        if (drop-- <= 0) break;
        this.buckets.delete(k);
      }
    }
  }
}

export type LimitRule = { limit: number; windowMs: number };

export const LIMITS = {
  checkout: { limit: 8, windowMs: 60_000 },
  generate: { limit: 6, windowMs: 60_000 },
  studio: { limit: 10, windowMs: 60_000 },
  upload: { limit: 20, windowMs: 60_000 },
  otp: { limit: 3, windowMs: 10 * 60_000 }, // Phase 2
  events: { limit: 120, windowMs: 60_000 }, // Phase 5: storefront funnel events, per IP
  export: { limit: 20, windowMs: 60_000 },
  domains: { limit: 20, windowMs: 60 * 60_000 }, // DNS checks per merchant
  enhance: { limit: 60, windowMs: 60 * 60_000 }, // Phase 4: photo enhance + studio scenes, per merchant
  platform: { limit: 60, windowMs: 60_000 }, // Phase 6: Shopify/Salla/Zid API calls, per merchant
  connect: { limit: 10, windowMs: 10 * 60_000 }, // Phase 6: OAuth starts, per merchant
  // Phase 7: a floor under every signed-in API call (src/lib/auth/session.ts), per merchant.
  merchantWrite: { limit: 120, windowMs: 60_000 },
  merchantRead: { limit: 600, windowMs: 60_000 },
  storefront: { limit: 60, windowMs: 60_000 }, // public storefront reads (order toast), per IP
  orderEmail: { limit: 60, windowMs: 60 * 60_000 }, // new-order emails, per merchant
  callback: { limit: 20, windowMs: 10 * 60_000 }, // OAuth returns, per IP
} satisfies Record<string, LimitRule>;

const g = globalThis as unknown as { __rl?: RateLimitStore };
const store = (): RateLimitStore => (g.__rl ??= new MemoryRateLimitStore());

export type LimitResult = { ok: boolean; remaining: number; retryAfterSec: number };

export function rateLimit(scope: keyof typeof LIMITS, id: string, s: RateLimitStore = store()): LimitResult {
  const rule = LIMITS[scope];
  // RATE_LIMIT_SCALE raises every limit (e.g. 10 for end-to-end test runs). Never set it in production.
  const limit = rule.limit * Math.max(1, Number(process.env.RATE_LIMIT_SCALE) || 1);
  const { count, resetAt } = s.hit(`${scope}:${id}`, rule.windowMs);
  return {
    ok: count <= limit,
    remaining: Math.max(0, limit - count),
    retryAfterSec: Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)),
  };
}

/**
 * Client IP behind one trusted proxy (Railway, Vercel, nginx). X-Real-IP is
 * set by the proxy itself. Otherwise the LAST X-Forwarded-For entry is the
 * address the proxy saw; earlier entries come from the client and can be
 * forged to dodge rate limits.
 */
/** A ready 429 response, or null when the call is within its limit. */
export function limited(scope: keyof typeof LIMITS, id: string): Response | null {
  const rl = rateLimit(scope, id);
  return rl.ok
    ? null
    : Response.json({ error: "rate_limited", retryAfterSec: rl.retryAfterSec }, { status: 429, headers: { "retry-after": String(rl.retryAfterSec) } });
}

export function clientIp(headers: Headers): string {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff.split(",").map((p) => p.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  return "local";
}

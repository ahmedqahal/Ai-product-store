import "server-only";

/**
 * Demo mode for merchant phone sign-in.
 *
 * With the mock OTP sender no SMS leaves the server, so the code is kept here
 * (in memory, 5 minutes) and the sign-in page may fetch it to show on screen.
 * This is an account-takeover hole on a real deployment, so it is on only
 * outside production or when AUTH_DEMO_CODES=1 is set explicitly (e2e tests).
 */
export function demoCodesEnabled(): boolean {
  return process.env.AUTH_DEMO_CODES === "1" || process.env.NODE_ENV !== "production";
}

const TTL_MS = 5 * 60_000;
const g = globalThis as unknown as { __demoCodes?: Map<string, { code: string; at: number }> };
const codes = () => (g.__demoCodes ??= new Map());

export function rememberDemoCode(phone: string, code: string): void {
  if (!demoCodesEnabled()) return;
  codes().set(phone, { code, at: Date.now() });
}

export function takeDemoCode(phone: string): string | null {
  if (!demoCodesEnabled()) return null;
  const hit = codes().get(phone);
  if (!hit || Date.now() - hit.at > TTL_MS) return null;
  return hit.code;
}

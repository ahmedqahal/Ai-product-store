import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Platform access tokens are sealed with AES-256-GCM before they touch the DB.
 * Key: INTEGRATIONS_KEY (base64, 32 bytes) or, if unset, derived from
 * BETTER_AUTH_SECRET with HKDF. Rotating either key means merchants reconnect.
 * Format: v1.<iv>.<tag>.<ciphertext>, all base64url.
 */
function key(): Buffer {
  const raw = process.env.INTEGRATIONS_KEY;
  if (raw) {
    const k = Buffer.from(raw, "base64");
    if (k.length !== 32) throw new Error("INTEGRATIONS_KEY must be 32 bytes, base64 (openssl rand -base64 32)");
    return k;
  }
  const base = process.env.BETTER_AUTH_SECRET;
  if (!base && process.env.NODE_ENV === "production") {
    throw new Error("Set INTEGRATIONS_KEY or BETTER_AUTH_SECRET before connecting a platform.");
  }
  return Buffer.from(hkdfSync("sha256", base || "dev-only-insecure-secret-change-me-0000000000", "one-product-store", "integrations-v1", 32));
}

export function seal(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

/** Returns null for anything that isn't a value we sealed with the current key. */
export function unseal(sealed: string | null | undefined): string | null {
  if (!sealed) return null;
  const [v, iv, tag, ct] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || ct === undefined) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** Signs the short-lived OAuth state cookie so it can't be forged or swapped. */
export function signState(payload: string): string {
  const mac = createHmac("sha256", key()).update(`state:${payload}`).digest("base64url");
  return `${Buffer.from(payload).toString("base64url")}.${mac}`;
}

export function verifyState(token: string | undefined): string | null {
  if (!token) return null;
  const [body, mac] = token.split(".");
  if (!body || !mac) return null;
  const payload = Buffer.from(body, "base64url").toString("utf8");
  const want = createHmac("sha256", key()).update(`state:${payload}`).digest();
  const got = Buffer.from(mac, "base64url");
  return got.length === want.length && timingSafeEqual(got, want) ? payload : null;
}

export function safeEqualHex(a: string, b: string): boolean {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

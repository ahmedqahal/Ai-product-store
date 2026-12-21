import type { Platform } from "@/lib/db/schema";
import { SandboxAdapter } from "./sandbox";
import { SallaAdapter } from "./salla";
import { ShopifyAdapter } from "./shopify";
import type { PlatformAdapter } from "./types";
import { ZidAdapter } from "./zid";

const ENV: Record<Platform, { id: string; secret: string }> = {
  shopify: { id: "SHOPIFY_CLIENT_ID", secret: "SHOPIFY_CLIENT_SECRET" },
  salla: { id: "SALLA_CLIENT_ID", secret: "SALLA_CLIENT_SECRET" },
  zid: { id: "ZID_CLIENT_ID", secret: "ZID_CLIENT_SECRET" },
};

export function appCredentials(platform: Platform, env: Record<string, string | undefined> = process.env) {
  const id = env[ENV[platform].id];
  const secret = env[ENV[platform].secret];
  return id && secret ? { id, secret } : null;
}

/**
 * Live adapter when this server has the platform's app credentials, sandbox otherwise.
 * A connection made in sandbox keeps using the sandbox even after keys are added.
 */
export function getAdapter(platform: Platform, mode?: "live" | "sandbox"): PlatformAdapter {
  const creds = appCredentials(platform);
  if (mode === "sandbox" || !creds) return new SandboxAdapter(platform);
  switch (platform) {
    case "shopify":
      return new ShopifyAdapter(creds.id, creds.secret);
    case "salla":
      return new SallaAdapter(creds.id, creds.secret);
    case "zid":
      return new ZidAdapter(creds.id, creds.secret, redirectUri("zid", "http://localhost"));
  }
}

/** The OAuth redirect URI registered with each platform: <app>/api/integrations/callback/<platform>. */
export function redirectUri(platform: Platform, requestOrigin: string): string {
  const base = process.env.BETTER_AUTH_URL || process.env.NEXT_PUBLIC_APP_URL || requestOrigin;
  return `${new URL(base).origin}/api/integrations/callback/${platform}`;
}

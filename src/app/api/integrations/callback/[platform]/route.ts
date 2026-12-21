import { NextResponse } from "next/server";
import { getMerchant } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { PLATFORMS, type Platform } from "@/lib/db/schema";
import { appCredentials, getAdapter, redirectUri } from "@/lib/integrations";
import { clientIp, rateLimit } from "@/lib/guard/rate-limit";
import { checkState, STATE_COOKIE } from "@/lib/integrations/oauth-state";
import { saveConnection } from "@/lib/integrations/repo";
import { normalizeShop, verifyShopifyQuery } from "@/lib/integrations/shopify";

/**
 * OAuth return. Checks, in order: our signed state cookie (CSRF and
 * merchant binding), Shopify's HMAC over the query, then exchanges the code.
 * Always lands back on /integrations with ?connected= or ?error=.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/integrations/callback/[platform]">) {
  const { platform } = await ctx.params;
  const url = new URL(req.url);
  const back = (q: string) => {
    const res = NextResponse.redirect(new URL(`/integrations?${q}`, url.origin));
    res.cookies.set(STATE_COOKIE, "", { maxAge: 0, path: "/api/integrations/callback" });
    return res;
  };
  if (!PLATFORMS.includes(platform as Platform)) return back("error=unknown_platform");
  if (!rateLimit("callback", clientIp(req.headers)).ok) return back("error=rate_limited");
  const p = platform as Platform;
  const merchant = await getMerchant(req.headers);
  if (!merchant) return NextResponse.redirect(new URL(`/sign-in?next=/integrations`, url.origin));

  const q = url.searchParams;
  if (q.get("error")) return back(`error=denied`);
  const state = checkState(readCookie(req, STATE_COOKIE), { platform: p, merchantId: merchant.id, state: q.get("state") });
  if (!state.ok) return back(`error=${state.error}`);

  const adapter = getAdapter(p);
  let shop: string | undefined;
  if (p === "shopify" && adapter.mode === "live") {
    const creds = appCredentials("shopify")!;
    shop = normalizeShop(q.get("shop") ?? "") ?? undefined;
    if (!shop || shop !== state.shop) return back("error=bad_shop");
    if (!verifyShopifyQuery(q, creds.secret)) return back("error=bad_hmac");
  }
  const code = q.get("code");
  if (!code || code.length > 512) return back("error=no_code");
  try {
    const connected = await adapter.exchangeCode({ code, redirectUri: redirectUri(p, url.origin), shop });
    const row = saveConnection(getDb(), merchant.id, p, adapter.mode, connected);
    return back(`connected=${row.id}`);
  } catch (e) {
    console.error(`[integrations] ${p} connect failed:`, e instanceof Error ? e.message : e);
    return back("error=exchange_failed");
  }
}

function readCookie(req: Request, name: string): string | undefined {
  const raw = req.headers.get("cookie") ?? "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

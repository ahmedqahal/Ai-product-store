import { NextResponse } from "next/server";
import { getMerchant } from "@/lib/auth/session";
import { PLATFORMS, type Platform } from "@/lib/db/schema";
import { rateLimit } from "@/lib/guard/rate-limit";
import { problem } from "@/lib/http/json";
import { getAdapter, redirectUri } from "@/lib/integrations";
import { newState, STATE_COOKIE } from "@/lib/integrations/oauth-state";
import { normalizeShop } from "@/lib/integrations/shopify";

/** Start connecting a platform: remember a signed nonce, then send the merchant to approve the app. */
export async function GET(req: Request, ctx: RouteContext<"/api/integrations/connect/[platform]">) {
  const { platform } = await ctx.params;
  if (!PLATFORMS.includes(platform as Platform)) return problem(404, "not_found");
  const p = platform as Platform;
  const origin = new URL(req.url).origin;
  const merchant = await getMerchant(req.headers);
  if (!merchant) return NextResponse.redirect(new URL(`/sign-in?next=/integrations`, origin));
  const rl = rateLimit("connect", merchant.id);
  if (!rl.ok) return NextResponse.redirect(new URL(`/integrations?error=rate_limited`, origin));

  const adapter = getAdapter(p);
  let shop: string | undefined;
  if (p === "shopify" && adapter.mode === "live") {
    shop = normalizeShop(new URL(req.url).searchParams.get("shop") ?? "") ?? undefined;
    if (!shop) return NextResponse.redirect(new URL(`/integrations?error=bad_shop`, origin));
  }
  const { nonce, cookie } = newState(p, merchant.id, shop);
  const res = NextResponse.redirect(adapter.authorizeUrl({ state: nonce, redirectUri: redirectUri(p, origin), shop }));
  res.cookies.set(STATE_COOKIE, cookie, {
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https:"),
    maxAge: 600,
    path: "/api/integrations/callback",
  });
  return res;
}

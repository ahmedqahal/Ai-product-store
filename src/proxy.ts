import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { isStoreHost } from "@/lib/growth/hosts";

const VISITOR_COOKIE = "op_vid"; // keep in sync with src/lib/growth/storefront.ts

/**
 * 1. Store traffic (/s/<slug>, or "/" on a store subdomain/custom domain):
 *    give the visitor an anonymous id cookie (for the funnel and A/B arms)
 *    and, for store domains, rewrite "/" to the domain resolver page.
 * 2. Builder pages and APIs: no session cookie means sign in first. This only
 *    checks that a cookie exists; every page and route handler then verifies
 *    the session and store ownership (src/lib/auth/session.ts).
 */
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const host = req.headers.get("host");
  const storeHost = pathname === "/" && isStoreHost(host);

  if (storeHost || pathname.startsWith("/s/")) {
    const existing = req.cookies.get(VISITOR_COOKIE)?.value;
    const vid = existing ?? crypto.randomUUID().replaceAll("-", "");
    const headers = new Headers(req.headers);
    if (!existing) headers.set("cookie", [req.headers.get("cookie"), `${VISITOR_COOKIE}=${vid}`].filter(Boolean).join("; "));
    const res = storeHost
      ? NextResponse.rewrite(new URL(`/d/${encodeURIComponent(host!.toLowerCase().replace(/:\d+$/, ""))}`, req.url), { request: { headers } })
      : NextResponse.next({ request: { headers } });
    if (!existing) {
      res.cookies.set(VISITOR_COOKIE, vid, { httpOnly: true, sameSite: "lax", secure: req.nextUrl.protocol === "https:", maxAge: 365 * 86400, path: "/" });
    }
    return res;
  }

  if (getSessionCookie(req)) return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/sign-in";
  url.search = `?next=${encodeURIComponent(pathname + req.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    "/", "/s/:path*", "/create", "/editor/:path*", "/dashboard/:path*", "/integrations/:path*", "/brand", "/business",
    "/api/stores/:path*", "/api/uploads", "/api/admin/:path*", "/api/studio/:path*", "/api/brand-kit", "/api/merchant/:path*", "/api/export/:path*", "/api/integrations/:path*",
  ],
};

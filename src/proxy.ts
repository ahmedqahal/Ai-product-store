import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Fast gate for merchant pages and builder APIs: no session cookie means
 * sign in first. This only checks that a cookie exists; every page and route
 * handler then verifies the session and that the merchant owns the store
 * (src/lib/auth/session.ts). Storefronts, checkout and receipts stay public.
 */
export function proxy(req: NextRequest) {
  if (getSessionCookie(req)) return NextResponse.next();
  if (req.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const url = req.nextUrl.clone();
  url.pathname = "/sign-in";
  url.search = `?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/", "/create", "/editor/:path*", "/dashboard/:path*", "/integrations/:path*", "/api/stores/:path*", "/api/uploads", "/api/admin/:path*", "/api/studio/:path*", "/api/brand-kit", "/brand"],
};

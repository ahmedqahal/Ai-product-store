import { NextResponse, type NextRequest } from "next/server";

/**
 * Optional lock for merchant pages while there is no real sign-in (Phase 1
 * runs as one demo merchant). Set ADMIN_PASSWORD to require HTTP Basic auth
 * on the builder; storefronts, checkout and order pages stay public.
 */
export function proxy(req: NextRequest) {
  const password = process.env.ADMIN_PASSWORD;
  if (!password) return NextResponse.next();

  const header = req.headers.get("authorization") ?? "";
  const [scheme, encoded] = header.split(" ");
  if (scheme === "Basic" && encoded) {
    const decoded = atob(encoded);
    const pass = decoded.slice(decoded.indexOf(":") + 1);
    if (timingSafeEqual(pass, password)) return NextResponse.next();
  }
  return new NextResponse("Authentication required", {
    status: 401,
    headers: { "www-authenticate": 'Basic realm="Store builder"' },
  });
}

function timingSafeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export const config = {
  matcher: ["/", "/create", "/editor/:path*", "/dashboard/:path*", "/integrations/:path*", "/api/stores/:path*", "/api/uploads", "/api/admin/:path*", "/api/studio/:path*"],
};

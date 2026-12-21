import type { NextConfig } from "next";

/**
 * Phase 7 security headers. Builder pages (dashboard, editor, integrations,
 * sign-in…) can't be framed (clickjacking); store pages and receipts can, so
 * merchants can embed them. No full CSP yet: ad pixels load third-party
 * scripts that differ per platform (see README, Known gaps).
 */
const common = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];
const noFraming = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: common },
      // Everything except store pages, receipts, store domains and media.
      { source: "/:path((?!s/|order/|d/|media/).*)", headers: noFraming },
    ];
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

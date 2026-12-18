import type { NextConfig } from "next";

// ---- m365 stream: security headers ----
const dev = process.env.NODE_ENV !== "production";

/**
 * Content Security Policy that works with Next.js without nonces: Next inlines small bootstrap scripts,
 * so script-src needs 'unsafe-inline' (dev also needs 'unsafe-eval' and a websocket for hot reload).
 * Everything is same-origin: no third-party scripts, fonts, images or API calls from the browser.
 * The Microsoft sign-in page is reached by top-level redirect, which CSP does not restrict.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${dev ? " ws: wss:" : ""}`,
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://login.microsoftonline.com",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "microphone=(self), camera=(), geolocation=(), payment=(), usb=(), interest-cohort=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  ...(dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]),
];
// ---- end m365 stream ----

const nextConfig: NextConfig = {
  // PGlite ships WASM; keep it out of the server bundle.
  serverExternalPackages: ["@electric-sql/pglite"],
  // ---- m365 stream ----
  poweredByHeader: false,
  experimental: {
    // The access gate (src/proxy.ts) buffers request bodies; allow the 20 MB import limit plus form overhead.
    proxyClientMaxBodySize: "21mb",
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Request-link pages carry a secret token in the URL: never leak it, never index it, never cache it.
      {
        source: "/r/:token*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Cache-Control", value: "no-store" },
        ],
      },
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
      // quality stream: the service worker must always be revalidated so fixes reach installed apps.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }, { key: "Content-Type", value: "application/javascript; charset=utf-8" }] },
    ];
  },
  // ---- end m365 stream ----
};

export default nextConfig;

import type { NextConfig } from "next";
import { securityHeadersFor } from "./src/server/security/csp";

// ---- m365 stream: security headers ----
const dev = process.env.NODE_ENV !== "production";

// outlook stream: headers come from src/server/security/csp.ts so each route gets exactly the policy it needs
// (frame-ancestors 'none' everywhere except the Outlook task pane under /addin/*).
const toList = (h: Record<string, string>) => Object.entries(h).map(([key, value]) => ({ key, value }));
const securityHeaders = toList(securityHeadersFor("/", dev));
const addinHeaders = toList(securityHeadersFor("/addin/taskpane", dev));
// mcp stream: the OAuth consent page may hand off to Claude's callback (form-action), nothing else changes.
const oauthHeaders = toList(securityHeadersFor("/oauth/authorize", dev));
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
      // deploy: never indexed, on every path.
      { source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }] },
      // Everything except /addin/*: frame-ancestors 'none'. (A negative lookahead keeps the two rules from merging.)
      { source: "/((?!addin(?:/|$)|oauth(?:/|$)).*)", headers: securityHeaders },
      { source: "/oauth/:path*", headers: [...oauthHeaders, { key: "Cache-Control", value: "no-store" }] },
      { source: "/addin/:path*", headers: [...addinHeaders, { key: "Cache-Control", value: "no-store" }] },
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

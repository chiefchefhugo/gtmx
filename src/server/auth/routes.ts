/**
 * Which paths are reachable without signing in. Everything else is private.
 * Kept as plain functions so the matcher is unit tested (src/server/auth/auth.test.ts).
 */
const PUBLIC_EXACT = new Set([
  "/api/health",
  "/signin",
  "/api/auth/signin",
  "/api/auth/setup",
  "/api/auth/microsoft",
  // OAuth callback: validates its own state cookie; a "connect" callback also requires a session.
  "/api/m365/callback",
  "/manifest.webmanifest",
  "/favicon.ico",
  "/robots.txt",
  // quality stream: the service worker script and its offline page (no data in either).
  // outlook stream: the Outlook task pane shell (no data; it pairs, then calls /api/addin/* with a bearer token).
  "/addin/taskpane",
  "/sw.js",
  "/offline.html",
]);

const PUBLIC_PATTERNS: RegExp[] = [
  /^\/_next\//, // build assets
  /^\/r\/[^/]+\/?$/, // public request form (one segment)
  /^\/api\/requests\/[^/]+\/?$/, // its API
  // outlook stream: handlers check the add-in bearer token (or session) themselves; "pair" is guarded by its one-time code.
  /^\/api\/addin\/(?:pair|lookup)\/?$/,
  /^\/addin\/icons\/icon-\d+\.png$/, // add-in icons are fetched by Outlook without cookies
  /^\/[\w-]+\.(?:svg|png|ico|txt|webmanifest|woff2?)$/, // top-level files in public/ and app icons
];

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_EXACT.has(pathname) || PUBLIC_PATTERNS.some((re) => re.test(pathname));
}

export const isApiPath = (pathname: string) => pathname === "/api" || pathname.startsWith("/api/");

/** Only same-site relative paths are allowed as post-sign-in destinations (no open redirect). */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || next.startsWith("/signin")) return "/";
  return next;
}

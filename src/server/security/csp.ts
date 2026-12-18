/**
 * Content Security Policy per route. Relative imports only: next.config.ts imports this file.
 *
 * Everywhere: frame-ancestors 'none'. Only /addin/* (the Outlook task pane) may be framed, and only by
 * Outlook hosts; it is also the only place that may load a third-party script: office.js from Microsoft's CDN.
 */
import { allowedRedirectUris, isLoopback } from "../mcp/config";

export const OFFICE_JS_ORIGIN = "https://appsforoffice.microsoft.com";

/** Hosts that frame add-in task panes (Outlook on the web, Microsoft 365 apps, government clouds). Desktop and mobile Outlook embed the pane in a native webview, which is not subject to frame-ancestors. */
export const OUTLOOK_FRAME_ANCESTORS = [
  "https://outlook.office.com",
  "https://outlook.office365.com",
  "https://outlook.live.com",
  "https://outlook.office365.us",
  "https://outlook-sdf.office.com",
  "https://*.outlook.office.com",
  "https://*.officeapps.live.com",
];

export const isAddinPath = (pathname: string) => pathname === "/addin" || pathname.startsWith("/addin/");

/** mcp stream: the OAuth consent page (/oauth/authorize). Its form posts to GTMx, which redirects to Claude's callback. */
export const isOAuthPath = (pathname: string) => pathname === "/oauth" || pathname.startsWith("/oauth/");

/**
 * Where the consent form may end up after GTMx's redirect (browsers apply form-action to redirects):
 * the origins of the allowed Claude callbacks, and any loopback port for Claude Code.
 */
export function oauthFormTargets(uris: string[] = allowedRedirectUris()): string[] {
  const out = new Set<string>();
  for (const u of uris) {
    try {
      const url = new URL(u);
      out.add(isLoopback(u) ? `http://${url.hostname}:*` : url.origin);
    } catch {
      /* ignore malformed entries */
    }
  }
  return [...out];
}

export function buildCsp(opts: { dev: boolean; addin?: boolean; oauth?: boolean }): string {
  const { dev, addin = false, oauth = false } = opts;
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}${addin ? ` ${OFFICE_JS_ORIGIN}` : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${dev ? " ws: wss:" : ""}`,
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    `form-action 'self' https://login.microsoftonline.com${oauth ? ` ${oauthFormTargets().join(" ")}` : ""}`,
    `frame-ancestors ${addin ? OUTLOOK_FRAME_ANCESTORS.join(" ") : "'none'"}`,
  ].join("; ");
}

/** The security headers for a path, as one object (used by next.config and tests). */
export function securityHeadersFor(pathname: string, dev: boolean): Record<string, string> {
  const addin = isAddinPath(pathname);
  const h: Record<string, string> = {
    "Content-Security-Policy": buildCsp({ dev, addin, oauth: isOAuthPath(pathname) }),
    "X-Content-Type-Options": "nosniff",
    // mcp stream: the consent page URL carries OAuth parameters (state, code_challenge): never leak them off-site. ("no-referrer" would make the consent form send Origin: null and fail the same-origin check.)
    "Referrer-Policy": isOAuthPath(pathname) ? "same-origin" : "strict-origin-when-cross-origin",
    "Permissions-Policy": addin
      ? "microphone=(), camera=(), geolocation=(), payment=(), usb=(), interest-cohort=()"
      : "microphone=(self), camera=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
    "Cross-Origin-Opener-Policy": addin ? "unsafe-none" : "same-origin",
    "Cross-Origin-Resource-Policy": addin ? "cross-origin" : "same-origin",
  };
  // X-Frame-Options has no allow-list syntax; it would block Outlook, so the add-in relies on frame-ancestors.
  if (!addin) h["X-Frame-Options"] = "DENY";
  if (!dev) h["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
  return h;
}

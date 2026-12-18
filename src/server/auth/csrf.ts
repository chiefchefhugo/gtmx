/**
 * CSRF defence for mutating requests: the browser's Origin (or Sec-Fetch-Site) must say same-origin.
 * Together with SameSite=Lax cookies this blocks cross-site form posts and fetches.
 * Requests with neither header come from non-browser clients, which carry no ambient cookie.
 */
const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

export function allowedOrigins(req: { url: string; headers: Headers }, env: NodeJS.ProcessEnv = process.env): string[] {
  const out = new Set<string>([new URL(req.url).origin]);
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (host) {
    const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? new URL(req.url).protocol.replace(":", "");
    out.add(`${proto}://${host.split(",")[0].trim()}`);
  }
  for (const o of (env.GTMX_PUBLIC_ORIGIN ?? "").split(",")) if (o.trim()) out.add(o.trim().replace(/\/$/, ""));
  return [...out];
}

export function csrfOk(req: { method: string; url: string; headers: Headers }, env: NodeJS.ProcessEnv = process.env): boolean {
  if (SAFE.has(req.method.toUpperCase())) return true;
  const origin = req.headers.get("origin");
  if (origin && origin !== "null") return allowedOrigins(req, env).includes(origin);
  if (origin === "null") return false;
  const site = req.headers.get("sec-fetch-site");
  if (site) return site === "same-origin" || site === "none";
  return true;
}

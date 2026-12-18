import { clientKey, rateLimit } from "../security/rate-limit";

/**
 * Public request-link endpoints are rate limited per client so nobody can guess tokens
 * (tokens are 192-bit random; unknown and malformed tokens get the same 404).
 */
export function publicTokenLimit(req: { method: string; headers: Headers }, pathname: string, now = Date.now()) {
  if (/^\/api\/requests\//.test(pathname)) {
    const write = req.method !== "GET" && req.method !== "HEAD";
    return rateLimit(`req-token:${write ? "w" : "r"}:${clientKey(req as Request)}`, write ? 10 : 60, 10 * 60_000, now);
  }
  if (/^\/r\//.test(pathname)) return rateLimit(`req-page:${clientKey(req as Request)}`, 60, 10 * 60_000, now);
  return null;
}

/**
 * In-memory fixed-window rate limiter. GTMx runs as one process (embedded PGlite allows one),
 * so process memory is the right place. Buckets live on globalThis to survive hot reload.
 */
type Bucket = { count: number; resetAt: number };

const g = globalThis as unknown as { __gtmxRate?: Map<string, Bucket> };
const buckets = () => (g.__gtmxRate ??= new Map());

export type RateResult = { ok: boolean; remaining: number; retryAfterSec: number };

export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()): RateResult {
  const m = buckets();
  if (m.size > 10_000) for (const [k, b] of m) if (b.resetAt <= now) m.delete(k);
  let b = m.get(key);
  if (!b || b.resetAt <= now) {
    b = { count: 0, resetAt: now + windowMs };
    m.set(key, b);
  }
  b.count++;
  return { ok: b.count <= limit, remaining: Math.max(0, limit - b.count), retryAfterSec: Math.ceil((b.resetAt - now) / 1000) };
}

export function resetRateLimit(key?: string): void {
  if (key) buckets().delete(key);
  else buckets().clear();
}

/** Best-effort client address for rate-limit keys (never used for authorisation). */
export function clientKey(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || req.headers.get("x-real-ip") || "local";
}

export function tooMany(r: RateResult): Response {
  return Response.json(
    { error: "Too many attempts. Wait a moment and try again." },
    { status: 429, headers: { "Retry-After": String(r.retryAfterSec) } },
  );
}

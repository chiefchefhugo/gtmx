/**
 * Access gate configuration (m365 stream).
 *
 * GTMX_AUTH=on|off. Default: ON in production builds (`next build && next start`), OFF in
 * `next dev` and tests so local development needs no sign-in.
 */
export function authEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  // review: a hosted deploy is on the public internet; GTMX_AUTH=off there would publish every account.
  if (env.VERCEL === "1" || env.GTMX_HOSTED === "1") return true;
  const v = env.GTMX_AUTH?.toLowerCase();
  if (v === "off" || v === "0" || v === "false") return false;
  if (v === "on" || v === "1" || v === "true") return true;
  return env.NODE_ENV === "production";
}

export type M365Mode = "stub" | "graph";

export function m365Mode(env: NodeJS.ProcessEnv = process.env): M365Mode {
  return env.GTMX_M365_MODE === "graph" ? "graph" : "stub";
}

export const SESSION_DAYS = 30;
export const SESSION_MS = SESSION_DAYS * 86_400_000;
/** Sliding expiry is refreshed at most this often per session (limits writes). */
export const SESSION_TOUCH_MS = 60 * 60_000;

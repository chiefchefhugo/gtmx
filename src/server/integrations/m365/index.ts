import type { M365Provider } from "./types";
import { stubM365 } from "./stub";

export type * from "./types";
export { stubMailbox } from "./stub";

/** Picks the Microsoft 365 implementation. Only the stub exists until Hugo approves a tenant. */
export function getM365(): M365Provider {
  const mode = process.env.GTMX_M365_MODE ?? "stub";
  if (mode === "stub") return stubM365;
  throw new Error(`GTMX_M365_MODE=${mode} is not implemented yet. Use "stub".`);
}

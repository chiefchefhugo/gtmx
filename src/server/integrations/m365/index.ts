import type { M365Provider } from "./types";
import { stubM365 } from "./stub";
import { createGraphM365 } from "./graph";
import { getAccessToken } from "./tokens";

export type * from "./types";
export { stubMailbox, stubCalendar } from "./stub";

let graph: M365Provider | null = null;

/**
 * Picks the Microsoft 365 implementation. Default "stub" (fake data, never touches a mailbox).
 * "graph" reads the owner's real mailbox and calendar through Microsoft Graph once connected in Settings.
 */
export function getM365(): M365Provider {
  const mode = process.env.GTMX_M365_MODE ?? "stub";
  if (mode === "stub") return stubM365;
  if (mode === "graph") {
    graph ??= createGraphM365({
      getAccessToken: async (opts) => {
        const { getDb } = await import("../../db/client");
        return getAccessToken(await getDb(), opts);
      },
    });
    return graph;
  }
  throw new Error(`GTMX_M365_MODE=${mode} is not supported. Use "stub" or "graph".`);
}

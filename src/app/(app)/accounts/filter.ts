import { isUuid } from "@/server/http";
import type { AccountFilter } from "@/server/queries/accounts";

const SORTS = new Set(["name", "recent", "driver"]);
const STATUSES = new Set(["prospect", "engaged", "customer", "paused", "disqualified"]);

export type LedgerParams = { q?: string; sort?: string; owner?: string; status?: string; starred?: string; country?: string; driver?: string };

/** Search params -> query filter (invalid values are dropped). */
export function toFilter(f: LedgerParams): AccountFilter {
  return {
    q: f.q?.slice(0, 120) || undefined,
    // "mandate" is the old name of the driver sort; old links keep working.
    sort: f.sort === "mandate" ? "driver" : SORTS.has(f.sort ?? "") ? (f.sort as AccountFilter["sort"]) : "name",
    ownerId: isUuid(f.owner) ? f.owner : undefined,
    status: STATUSES.has(f.status ?? "") ? (f.status as AccountFilter["status"]) : undefined,
    starred: f.starred === "1" ? true : undefined,
    country: /^[A-Za-z]{2}$/.test(f.country ?? "") ? f.country!.toUpperCase() : undefined,
    driverId: isUuid(f.driver) ? f.driver : undefined,
  };
}


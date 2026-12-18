/**
 * The SQL side of driver scope matching. Mirrors driverApplies() in ./constants.ts:
 * each non-empty list must match; countries against HQ or any entity, industries as a
 * case-insensitive substring of the account industry, size bands exactly.
 */
import { sql, type SQL } from "drizzle-orm";
import * as S from "../db/schema";

/** True when the `drivers` row applies to the `accounts` row in the same query. */
export function scopeSql(): SQL {
  return sql`(
    (cardinality(${S.drivers.countries}) = 0
      or ${S.accounts.hqCountry} = any(${S.drivers.countries})
      or exists (select 1 from ${S.accountLocations} l where l.account_id = ${S.accounts.id} and l.country = any(${S.drivers.countries})))
    and (cardinality(${S.drivers.industries}) = 0
      or exists (select 1 from unnest(${S.drivers.industries}) i where btrim(i) <> '' and position(lower(btrim(i)) in lower(coalesce(${S.accounts.industry}, ''))) > 0))
    and (cardinality(${S.drivers.sizeBands}) = 0 or ${S.accounts.sizeBand} = any(${S.drivers.sizeBands}))
  )`;
}

/** Entities of the account inside the driver's countries (all entities when the driver is not country-bound), at least 1. */
export function entityCountSql(): SQL<number> {
  return sql<number>`greatest(1, (select count(*)::int from ${S.accountLocations} l where l.account_id = ${S.accounts.id} and (cardinality(${S.drivers.countries}) = 0 or l.country = any(${S.drivers.countries}))))`;
}

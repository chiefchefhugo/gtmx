/** URL query <-> audience spec for /campaigns/new. Pure, safe on server and client. */
import type { AudienceFilterInput, AudienceSpec } from "@/server/campaigns/constants";

type Params = Record<string, string | string[] | undefined>;

const many = (v: string | string[] | undefined) =>
  (Array.isArray(v) ? v : v ? [v] : [])
    .flatMap((x) => x.split(","))
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 40);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** null when the query names no audience yet (show the chooser). */
export function specFromParams(p: Params): AudienceSpec | null {
  const driver = typeof p.driver === "string" && UUID.test(p.driver) ? p.driver : null;
  if (driver) return { driverId: driver };
  const f: AudienceFilterInput = {};
  const countries = many(p.country).map((c) => c.toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c));
  if (countries.length) f.countries = countries;
  const industries = many(p.industry).map((s) => s.slice(0, 80));
  if (industries.length) f.industries = industries;
  const sizes = many(p.size);
  if (sizes.length) f.sizeBands = sizes;
  const owners = many(p.owner).filter((x) => UUID.test(x));
  if (owners.length) f.ownerIds = owners;
  const statuses = many(p.status).filter((s): s is "prospect" | "engaged" => s === "prospect" || s === "engaged");
  if (statuses.length) f.statuses = statuses;
  if (p.starred === "1" || p.starred === "true" || p.starred === "on") f.starred = true;
  return Object.keys(f).length ? { filter: f } : null;
}

export function hrefForSpec(spec: AudienceSpec): string {
  const q = new URLSearchParams();
  if (spec.driverId) q.set("driver", spec.driverId);
  const f = spec.filter ?? {};
  for (const c of f.countries ?? []) q.append("country", c);
  for (const i of f.industries ?? []) q.append("industry", i);
  for (const s of f.sizeBands ?? []) q.append("size", s);
  for (const o of f.ownerIds ?? []) q.append("owner", o);
  for (const s of f.statuses ?? []) q.append("status", s);
  if (f.starred) q.set("starred", "1");
  return `/campaigns/new${q.size ? `?${q}` : ""}`;
}

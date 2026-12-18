/** Business drivers in the database: CRUD, presets, import. */
import { asc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { HttpError } from "../http";
import type { DriverSeed } from "./constants";
import { DEFAULT_PRESET, getPreset, PRESETS } from "./presets";

export type Driver = typeof S.drivers.$inferSelect;
export type DriverInput = DriverSeed & { active?: boolean };

const BOOTSTRAP_KEY = "drivers.bootstrapped";

const clean = (d: DriverInput) => ({
  name: d.name.trim(),
  category: d.category,
  categoryLabel: d.categoryLabel?.trim() || null,
  description: d.description?.trim() || null,
  countries: [...new Set(d.countries.map((c) => c.trim().toUpperCase()).filter(Boolean))],
  industries: [...new Set(d.industries.map((c) => c.trim()).filter(Boolean))],
  sizeBands: [...new Set(d.sizeBands)],
  date: d.date || null,
  phase: d.phase?.trim() || null,
  sourceUrl: d.sourceUrl?.trim() || null,
  lastChecked: d.lastChecked || null,
  confidence: d.confidence,
  ...(d.active === undefined ? {} : { active: d.active }),
});

/** All drivers, dated first by date, ongoing last. */
export async function listDrivers(db: Db, opts: { activeOnly?: boolean } = {}): Promise<Driver[]> {
  return db
    .select()
    .from(S.drivers)
    .where(opts.activeOnly ? eq(S.drivers.active, true) : undefined)
    .orderBy(sql`${S.drivers.date} asc nulls last`, asc(S.drivers.name));
}

export const getDriver = async (db: Db, id: string) => (await db.select().from(S.drivers).where(eq(S.drivers.id, id)))[0] ?? null;

export async function createDriver(db: Db, d: DriverInput): Promise<Driver> {
  const [row] = await db.insert(S.drivers).values(clean(d)).returning();
  return row;
}

export async function updateDriver(db: Db, id: string, d: DriverInput): Promise<Driver> {
  const [row] = await db.update(S.drivers).set({ ...clean(d), updatedAt: new Date() }).where(eq(S.drivers.id, id)).returning();
  if (!row) throw new HttpError(404, "Driver not found");
  return row;
}

/** Products keep only ids of drivers that still exist. */
async function unlinkProducts(db: Db, ids: string[]) {
  for (const id of ids) await db.execute(sql`update products set driver_ids = array_remove(driver_ids, ${id}::uuid) where ${id}::uuid = any(driver_ids)`);
}

export async function deleteDriver(db: Db, id: string): Promise<void> {
  const res = await db.delete(S.drivers).where(eq(S.drivers.id, id)).returning({ id: S.drivers.id });
  if (!res.length) throw new HttpError(404, "Driver not found");
  await unlinkProducts(db, [id]);
}

const presetIdentity = (d: { name: string; date: string | null; phase?: string | null }) => `${d.name.toLowerCase()}|${d.date ?? ""}|${(d.phase ?? "").toLowerCase()}`;

/** Install a preset. Idempotent: drivers already installed from it (same name, date and phase) are kept as they are, edits included. */
export async function installPreset(db: Db, key: string): Promise<{ added: number; kept: number }> {
  const preset = getPreset(key);
  if (!preset) throw new HttpError(404, "Unknown preset");
  const existing = await db.select({ name: S.drivers.name, date: S.drivers.date, phase: S.drivers.phase }).from(S.drivers).where(eq(S.drivers.presetKey, key));
  const have = new Set(existing.map(presetIdentity));
  const fresh = preset.drivers().filter((d) => !have.has(presetIdentity(d)));
  if (fresh.length) await db.insert(S.drivers).values(fresh.map((d) => ({ ...clean(d), presetKey: key })));
  return { added: fresh.length, kept: existing.length };
}

export async function removePreset(db: Db, key: string): Promise<{ removed: number }> {
  if (!getPreset(key)) throw new HttpError(404, "Unknown preset");
  const res = await db.delete(S.drivers).where(eq(S.drivers.presetKey, key)).returning({ id: S.drivers.id });
  await unlinkProducts(db, res.map((r) => r.id));
  return { removed: res.length };
}

export type PresetStatus = { key: string; name: string; description: string; total: number; installed: number };

export async function presetStatus(db: Db): Promise<PresetStatus[]> {
  const rows = await db
    .select({ key: S.drivers.presetKey, n: sql<number>`count(*)::int` })
    .from(S.drivers)
    .where(sql`${S.drivers.presetKey} is not null`)
    .groupBy(S.drivers.presetKey);
  const n = new Map(rows.map((r) => [r.key, r.n]));
  return PRESETS.map((p) => ({ key: p.key, name: p.name, description: p.description, total: p.drivers().length, installed: n.get(p.key) ?? 0 }));
}

/**
 * First run: install the default preset once, so a new database has drivers to show.
 * Removing the preset later sticks (the flag stays set).
 */
export async function ensureDefaultDrivers(db: Db): Promise<void> {
  const [flag] = await db.select().from(S.appSettings).where(eq(S.appSettings.key, BOOTSTRAP_KEY));
  if (flag) return;
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(S.drivers);
  if (n === 0) await installPreset(db, DEFAULT_PRESET);
  await db.insert(S.appSettings).values({ key: BOOTSTRAP_KEY, value: true }).onConflictDoNothing();
}

/** Import: same name and date updates the driver, otherwise a new one is created. */
export async function importDrivers(db: Db, items: DriverSeed[]): Promise<{ created: number; updated: number }> {
  let created = 0;
  let updated = 0;
  const existing = await db.select({ id: S.drivers.id, name: S.drivers.name, date: S.drivers.date }).from(S.drivers);
  for (const d of items) {
    const hit = existing.find((e) => e.name.toLowerCase() === d.name.trim().toLowerCase() && (e.date ?? null) === (d.date ?? null));
    if (hit) {
      await updateDriver(db, hit.id, d);
      updated++;
    } else {
      const row = await createDriver(db, d);
      existing.push({ id: row.id, name: row.name, date: row.date });
      created++;
    }
  }
  return { created, updated };
}

/** Driver names by id, for showing a product's linked drivers. */
export async function driverNames(db: Db, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await db.select({ id: S.drivers.id, name: S.drivers.name }).from(S.drivers).where(inArray(S.drivers.id, ids));
  return new Map(rows.map((r) => [r.id, r.name]));
}

import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createDb, type Db } from "../db/create";
import * as S from "../db/schema";
import { listAccounts } from "../queries/accounts";
import { driverMatches, getAccountDrivers, whyNowLine } from "./account";
import { categoryLabel, daysTo, driverApplies, relDays, type DriverScope, type ScopeAccount } from "./constants";
import { parseCategory, parseDriverDate, parseDrivers } from "./import";
import { getPreset } from "./presets";
import { MANDATES, mandateDrivers } from "./presets/eu-einvoicing";
import { createDriver, ensureDefaultDrivers, getDriver, importDrivers, installPreset, listDrivers, presetStatus, removePreset, updateDriver, type Driver } from "./store";
import { buildStrip, driverStrip } from "./strip";
import { BulkBody } from "@/app/api/accounts/bulk/schema";
import { bulkUpdateAccounts } from "../queries/accounts-bulk";
import { errorsToCsv, mapPreviewRows, mappingProblem } from "@/components/import/map-preview";
let db: Db;

const TODAY = "2026-12-18";
const NOW = new Date("2026-12-18T10:00:00Z");
const scope = (o: Partial<DriverScope> = {}): DriverScope => ({ countries: [], industries: [], sizeBands: [], ...o });

describe("EU e-invoicing preset", () => {
  it("has a source, date and check date for every phase", () => {
    for (const m of MANDATES) {
      expect(m.lastChecked).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      for (const p of m.phases) {
        expect(p.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(p.sourceUrl).toMatch(/^https:\/\//);
      }
    }
  });
  it("turns every phase into a regulation driver named after the country and its system", () => {
    const ds = mandateDrivers();
    expect(ds.length).toBe(MANDATES.reduce((n, m) => n + m.phases.length, 0));
    const names = new Set(ds.map((d) => d.name));
    for (const n of ["Poland KSeF", "Germany e-invoicing", "Belgium e-reporting", "Croatia eRa\u010dun", "Finland ViDA", "Italy SDI"]) expect(names).toContain(n);
    expect(ds.every((d) => d.category === "regulation" && d.countries.length === 1)).toBe(true);
    expect(ds.find((d) => d.name === "Norway e-invoicing")?.confidence).toBe("to_confirm");
    expect(getPreset("eu-einvoicing")?.drivers().length).toBe(ds.length);
  });
});

describe("dates and labels", () => {
  it("counts whole days, null when ongoing", () => {
    expect(daysTo("2027-01-01", TODAY)).toBe(14);
    expect(daysTo("2026-12-18", NOW)).toBe(0);
    expect(daysTo("2026-12-08", TODAY)).toBe(-10);
    expect(daysTo(null, TODAY)).toBeNull();
    expect(relDays(14)).toBe("in 14 days");
    expect(relDays(-10)).toBe("10 days ago");
    expect(relDays(null)).toBe("ongoing");
  });
  it("prefers the driver's own label over the category name", () => {
    expect(categoryLabel({ category: "event", categoryLabel: "Trade fair" })).toBe("Trade fair");
    expect(categoryLabel({ category: "leadership_change", categoryLabel: null })).toBe("Leadership change");
  });
  it("writes the why-now line from the driver name", () => {
    expect(whyNowLine({ name: "Poland KSeF", daysTo: 14, entityCount: 2 })).toBe("Poland KSeF in 14 days · 2 entities");
    expect(whyNowLine({ name: "Poland KSeF", daysTo: 14, entityNames: ["Acme Sp. z o.o."], entityCount: 1 })).toBe("Poland KSeF in 14 days · Acme Sp. z o.o.");
    expect(whyNowLine({ name: "Budget season", daysTo: null })).toBe("Budget season · ongoing");
    expect(whyNowLine({ name: "New CFO appointed", daysTo: -12, kind: "trigger" })).toBe("New CFO appointed 12 days ago");
  });
});

describe("scope matching", () => {
  const acct: ScopeAccount = { countries: ["FI", "PL"], industry: "Logistics and warehousing", sizeBand: "250-999" };
  it("an empty scope applies to every account", () => {
    expect(driverApplies(scope(), acct)).toBe(true);
    expect(driverApplies(scope(), { countries: [], industry: null, sizeBand: null })).toBe(true);
  });
  it("needs every non-empty list to match", () => {
    expect(driverApplies(scope({ countries: ["pl"] }), acct)).toBe(true);
    expect(driverApplies(scope({ countries: ["DE"] }), acct)).toBe(false);
    expect(driverApplies(scope({ industries: ["logistics"] }), acct)).toBe(true);
    expect(driverApplies(scope({ industries: ["Retail"] }), acct)).toBe(false);
    expect(driverApplies(scope({ industries: ["Retail"] }), { ...acct, industry: null })).toBe(false);
    expect(driverApplies(scope({ sizeBands: ["250-999", "5000+"] }), acct)).toBe(true);
    expect(driverApplies(scope({ sizeBands: ["5000+"] }), acct)).toBe(false);
    expect(driverApplies(scope({ countries: ["PL"], industries: ["Logistics"], sizeBands: ["5000+"] }), acct)).toBe(false);
  });
});

describe("strip", () => {
  const d = (id: string, name: string, date: string | null, extra: Partial<Driver> = {}) =>
    ({ id, name, category: "regulation", categoryLabel: null, date, phase: null, confidence: "confirmed", sourceUrl: null, lastChecked: null, description: null, ...extra }) as Driver;
  it("sorts by date, keeps the nearest phase per name, drops past and empty drivers, ongoing last", () => {
    const rows = buildStrip(
      [d("de1", "Germany e-invoicing", "2028-01-01"), d("de0", "Germany e-invoicing", "2027-01-01"), d("pl", "Poland KSeF", "2027-01-01"), d("it", "Italy SDI", "2019-01-01"), d("fr", "France e-invoicing", "2027-09-01"), d("bud", "Budget season", null, { category: "seasonal" })],
      { de1: 10, de0: 10, pl: 25, it: 99, fr: 0, bud: 3 },
      TODAY,
    );
    expect(rows.map((r) => r.id)).toEqual(["pl", "de0", "bud"]); // PL/DE tie: more accounts first
    expect(rows[0].daysAway).toBe(14);
    expect(rows[2]).toMatchObject({ date: null, daysAway: null, label: "Seasonal" });
  });
});

describe("CSV import parsing", () => {
  it("parses CSV and pasted tab-separated rows, maps categories and flags bad rows", () => {
    const csv = [
      "Name,Category,Date,Countries,Industries,Sizes,Phase,Source,Confidence",
      '"Nordic logistics fair","Trade fair","2027-03-10","FI;Sweden","Logistics","250-999;bogus","Stand B12","https://example.com/fair","to confirm"',
      '"Budget season","seasonal","","","","","","",""',
      '"Bad date","event","31/02/2027","","","","","",""',
      ',"event","2027-01-01","","","","","",""',
    ].join("\n");
    const r = parseDrivers(csv);
    expect(r.drivers.map((x) => x.name)).toEqual(["Nordic logistics fair", "Budget season"]);
    expect(r.drivers[0]).toMatchObject({ category: "other", categoryLabel: "Trade fair", date: "2027-03-10", countries: ["FI", "SE"], industries: ["Logistics"], sizeBands: ["250-999"], sourceUrl: "https://example.com/fair", confidence: "to_confirm" });
    expect(r.drivers[1]).toMatchObject({ category: "seasonal", categoryLabel: null, date: null, confidence: "confirmed" });
    expect(r.errors.map((e) => e.row)).toEqual([4, 5]);

    const tsv = "name\tcategory\tdate\nNew CFO season\tLeadership change\t01.04.2027";
    expect(parseDrivers(tsv).drivers[0]).toMatchObject({ name: "New CFO season", category: "leadership_change", date: "2027-04-01" });
    expect(parseDrivers("category,date\nevent,2027-01-01").errors[0].message).toMatch(/name column/);
  });
  it("reads dates in three formats and refuses impossible ones", () => {
    expect(parseDriverDate("2027-1-5")).toBe("2027-01-05");
    expect(parseDriverDate("05/01/2027")).toBe("2027-01-05");
    expect(parseDriverDate("ongoing")).toBeNull();
    expect(parseDriverDate("next spring")).toBeUndefined();
    expect(parseCategory("Funding")).toEqual({ category: "funding", categoryLabel: null });
  });
});

describe("drivers in the database", () => {
  let ids: string[];
  beforeAll(async () => {
    db = await createDb({ pgliteDir: "memory" });
    const a = await db
      .insert(S.accounts)
      .values([
        { name: "Acct 1", nameKey: "acct 1", industry: "Logistics", sizeBand: "250-999", hqCountry: "FI" },
        { name: "Acct 2", nameKey: "acct 2", industry: "Retail", sizeBand: "5000+", hqCountry: "FI" },
        { name: "Acct 3", nameKey: "acct 3", industry: "Logistics", sizeBand: "50-249", hqCountry: "XX" },
      ])
      .returning({ id: S.accounts.id });
    ids = a.map((x) => x.id);
    await db.insert(S.accountLocations).values([
      { accountId: ids[0], country: "FI", type: "hq" },
      { accountId: ids[0], country: "PL", type: "subsidiary", entityName: "Acct Polska Sp. z o.o." },
      { accountId: ids[1], country: "FI", type: "hq" },
      { accountId: ids[1], country: "PL", type: "branch" },
      { accountId: ids[1], country: "DE", type: "subsidiary" },
      { accountId: ids[2], country: "XX", type: "hq" },
    ]);
  });

  it("installs a preset idempotently, keeps edits, and removes it cleanly", async () => {
    const first = await installPreset(db, "eu-einvoicing");
    expect(first.added).toBe(mandateDrivers().length);
    const [pl] = await db.select().from(S.drivers).where(eq(S.drivers.name, "Poland KSeF")).limit(1);
    await updateDriver(db, pl.id, { ...pl, description: "My own note" });
    const again = await installPreset(db, "eu-einvoicing");
    expect(again).toEqual({ added: 0, kept: first.added });
    expect((await getDriver(db, pl.id))?.description).toBe("My own note");
    expect((await presetStatus(db)).find((p) => p.key === "eu-einvoicing")).toMatchObject({ installed: first.added, total: first.added });

    await db.delete(S.drivers).where(eq(S.drivers.id, pl.id));
    expect((await installPreset(db, "eu-einvoicing")).added).toBe(1); // "Add missing"

    const [prod] = await db.insert(S.products).values({ name: "P", oneLiner: "x", driverIds: [pl.id] }).returning();
    const anyPreset = (await db.select().from(S.drivers).where(eq(S.drivers.presetKey, "eu-einvoicing")))[0];
    await db.update(S.products).set({ driverIds: [anyPreset.id] }).where(eq(S.products.id, prod.id));
    expect((await removePreset(db, "eu-einvoicing")).removed).toBe(first.added);
    expect(await db.select().from(S.drivers)).toEqual([]);
    expect((await db.select().from(S.products).where(eq(S.products.id, prod.id)))[0].driverIds).toEqual([]);
    await expect(installPreset(db, "nope")).rejects.toThrow(/Unknown preset/);
  });

  it("first run installs the default preset once; removing it sticks", async () => {
    await ensureDefaultDrivers(db);
    const n = (await db.select().from(S.drivers)).length;
    expect(n).toBe(mandateDrivers().length);
    await removePreset(db, "eu-einvoicing");
    await ensureDefaultDrivers(db);
    expect(await db.select().from(S.drivers)).toEqual([]);
  });

  it("getAccountDrivers matches scope in SQL like driverApplies, and adds the account's triggers", async () => {
    const pl = await createDriver(db, { name: "Poland KSeF", category: "regulation", countries: ["PL"], industries: [], sizeBands: [], date: "2027-01-01", phase: "Smallest taxpayers", confidence: "confirmed" });
    await createDriver(db, { name: "Logistics fair", category: "event", categoryLabel: "Trade fair", countries: [], industries: ["logist"], sizeBands: ["250-999"], date: "2027-03-10", confidence: "to_confirm" });
    await createDriver(db, { name: "Budget season", category: "seasonal", countries: ["FI"], industries: [], sizeBands: [], date: null, confidence: "confirmed" });
    await createDriver(db, { name: "Old rule", category: "regulation", countries: ["PL"], industries: [], sizeBands: [], date: "2020-01-01", confidence: "confirmed" });
    await db.insert(S.drivers).values({ name: "Paused", category: "other", active: false });
    await db.insert(S.triggers).values([
      { type: "job_change", accountId: ids[0], date: "2026-12-06", title: "New CFO appointed" },
      { type: "news", country: "PL", date: "2026-12-10", title: "Polish logistics strike" },
      { type: "mandate", country: "PL", date: "2027-01-01", title: "Legacy mandate row" },
      { type: "funding", accountId: ids[1], date: "2026-12-01", title: "Not this account" },
    ]);

    const a1 = await getAccountDrivers(db, ids[0], { now: NOW });
    expect(a1.map((x) => x.name)).toEqual(["Poland KSeF", "Polish logistics strike", "New CFO appointed", "Logistics fair", "Budget season"]);
    const k = a1.find((x) => x.id === pl.id)!;
    expect(k).toMatchObject({ kind: "driver", label: "Regulation", daysTo: 14, countries: ["PL"], entityNames: ["Acct Polska Sp. z o.o."], whyNow: "Poland KSeF in 14 days · Acct Polska Sp. z o.o." });
    expect(a1.find((x) => x.name === "Logistics fair")).toMatchObject({ label: "Trade fair", confidence: "to_confirm" });
    expect(a1.find((x) => x.name === "New CFO appointed")).toMatchObject({ kind: "trigger", label: "Job change", whyNow: "New CFO appointed 12 days ago" });

    const a2 = (await getAccountDrivers(db, ids[1], { now: NOW })).map((x) => x.name);
    expect(a2).toEqual(expect.arrayContaining(["Poland KSeF", "Budget season", "Not this account"]));
    expect(a2).not.toContain("Logistics fair"); // wrong industry and size
    expect(await getAccountDrivers(db, ids[2], { now: NOW })).toEqual([]);
    expect((await getAccountDrivers(db, ids[0], { now: NOW, pastDays: 10_000 })).map((x) => x.name)).toContain("Old rule");

    // SQL and the pure matcher agree for every (driver, account) pair.
    const drivers = await listDrivers(db, { activeOnly: true });
    for (const id of ids) {
      const [acc] = await db.select().from(S.accounts).where(eq(S.accounts.id, id));
      const locs = await db.select().from(S.accountLocations).where(eq(S.accountLocations.accountId, id));
      const sa: ScopeAccount = { countries: [acc.hqCountry!, ...locs.map((l) => l.country)], industry: acc.industry, sizeBand: acc.sizeBand };
      const sql = new Set((await getAccountDrivers(db, id, { now: NOW, pastDays: 10_000, triggerDays: 0 })).filter((x) => x.kind === "driver").map((x) => x.id));
      for (const d of drivers) expect(sql.has(d.id), `${d.name} / ${acc.name}`).toBe(driverApplies(d, sa));
    }
  });

  it("counts accounts per driver for the strip and filters the ledger by driver", async () => {
    const rows = await driverStrip(db, NOW);
    expect(rows.map((r) => [r.name, r.accounts])).toEqual([["Poland KSeF", 2], ["Logistics fair", 1], ["Budget season", 2]]);
    const pl = rows[0].id;
    const page = await listAccounts(db, { driverId: pl });
    expect(page.items.map((x) => x.name).sort()).toEqual(["Acct 1", "Acct 2"]);
    expect((await listAccounts(db, { country: "DE" })).items.map((x) => x.name)).toEqual(["Acct 2"]);
  });

  it("imports by name and date: updates the same driver, creates new ones", async () => {
    const r = await importDrivers(db, parseDrivers("name,date,description\nPoland KSeF,2027-01-01,Updated\nNew thing,,Fresh").drivers);
    expect(r).toEqual({ created: 1, updated: 1 });
    const [pl] = await db.select().from(S.drivers).where(eq(S.drivers.name, "Poland KSeF"));
    expect(pl.description).toBe("Updated");
  });

  it("scoring and fit read drivers, not legacy mandate triggers", async () => {
    const m = await driverMatches(db, NOW);
    const a1 = m.filter((x) => x.accountId === ids[0]).map((x) => x.name);
    expect(a1).toEqual(expect.arrayContaining(["Poland KSeF", "Logistics fair", "Budget season"]));
    expect(a1).not.toContain("Legacy mandate row");
    expect(m.find((x) => x.accountId === ids[0] && x.name === "Poland KSeF")?.entityCount).toBe(1);
  });
});

describe("bulk update", () => {
  it("bulk-updates accounts", async () => {
    const ids = (await db.select({ id: S.accounts.id }).from(S.accounts)).map((r) => r.id);
    expect(await bulkUpdateAccounts(db, ids, { starred: true })).toBe(ids.length);
    const rows = await db.select().from(S.accounts);
    expect(rows.every((r) => r.starred)).toBe(true);
  });
});

describe("bulk validation", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  it("accepts a valid patch", () => {
    expect(BulkBody.safeParse({ ids: [id], patch: { starred: true } }).success).toBe(true);
    expect(BulkBody.safeParse({ ids: [id], patch: { ownerId: null } }).success).toBe(true);
  });
  it("rejects empty, oversized, unknown and malformed input", () => {
    expect(BulkBody.safeParse({ ids: [], patch: { starred: true } }).success).toBe(false);
    expect(BulkBody.safeParse({ ids: Array(501).fill(id), patch: { starred: true } }).success).toBe(false);
    expect(BulkBody.safeParse({ ids: Array(500).fill(id), patch: { starred: true } }).success).toBe(true);
    expect(BulkBody.safeParse({ ids: [id], patch: {} }).success).toBe(false);
    expect(BulkBody.safeParse({ ids: [id], patch: { name: "x" } }).success).toBe(false);
    expect(BulkBody.safeParse({ ids: ["nope"], patch: { starred: true } }).success).toBe(false);
    expect(BulkBody.safeParse({ ids: [id], patch: { status: "bogus" } }).success).toBe(false);
  });
});

describe("mapping preview", () => {
  const fields = [{ key: "name", label: "Company name", required: true }, { key: "website", label: "Website" }];
  const sample = [{ Co: "Pohja Oy", Site: "", Alt: "pohja.example", Junk: "x" }, { Co: "Kuusi", Site: "kuusi.example", Alt: "", Junk: "y" }];
  it("applies mapping, first non-empty wins, ignore and extra respected", () => {
    const r = mapPreviewRows(sample, { Co: "name", Site: "website", Alt: "website", Junk: "extra" }, fields);
    expect(r.columns.map((c) => c.key)).toEqual(["name", "website"]);
    expect(r.rows).toEqual([{ name: "Pohja Oy", website: "pohja.example" }, { name: "Kuusi", website: "kuusi.example" }]);
    expect(r.extraCount).toBe(1);
    expect(mapPreviewRows(sample, { Co: "name", Site: "", Alt: "", Junk: "" }, fields).columns).toHaveLength(1);
  });
  it("flags missing required fields", () => {
    expect(mappingProblem("accounts", { A: "website" })).toMatch(/Company name/);
    expect(mappingProblem("accounts", { A: "name" })).toBeNull();
    expect(mappingProblem("contacts", { A: "title" })).toMatch(/Email/);
    expect(mappingProblem("contacts", { A: "firstName", B: "lastName" })).toBeNull();
  });
  it("quotes CSV errors", () => {
    expect(errorsToCsv([{ row: 3, message: 'Bad "x", y' }])).toBe('\uFEFFrow,message\r\n3,"Bad ""x"", y"\r\n');
    // Formula injection: a cell from the uploaded file that starts with = is neutralised.
    expect(errorsToCsv([{ row: 4, message: "=HYPERLINK(\"x\")" }])).toBe('\uFEFFrow,message\r\n4,"\'=HYPERLINK(""x"")"\r\n');
  });
});

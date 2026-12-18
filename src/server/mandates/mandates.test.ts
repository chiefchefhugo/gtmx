import { beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db } from "../db/create";
import * as S from "../db/schema";
import { MANDATES } from "./data";
import { buildStrip, nextPhase } from "./next";
import { accountCountsByCountry, mandateStrip } from "../queries/mandates";
import { BulkBody } from "@/app/api/accounts/bulk/schema";
import { bulkUpdateAccounts } from "../queries/accounts-bulk";
import { errorsToCsv, mapPreviewRows, mappingProblem } from "@/components/import/map-preview";

const get = (c: string) => MANDATES.find((m) => m.code === c)!;

describe("mandate table", () => {
  it("has a source, date and check date for every phase", () => {
    for (const m of MANDATES) {
      expect(m.lastChecked).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      for (const p of m.phases) {
        expect(p.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(p.sourceUrl).toMatch(/^https:\/\//);
      }
    }
  });
});

describe("next deadline", () => {
  it("skips phases already in force and includes today", () => {
    expect(nextPhase(get("PL"), "2026-12-18")?.date).toBe("2027-01-01");
    expect(nextPhase(get("PL"), "2027-01-01")?.date).toBe("2027-01-01");
    expect(nextPhase(get("PL"), "2027-01-02")).toBeNull();
    expect(nextPhase(get("DE"), "2027-06-01")?.date).toBe("2028-01-01");
  });
  it("returns null when nothing is ahead", () => {
    expect(nextPhase(get("IT"), "2026-12-18")).toBeNull();
  });
  it("sorts the strip by date, drops empty and finished countries", () => {
    const rows = buildStrip({ FI: 40, DE: 10, PL: 25, IT: 99, FR: 0, BE: 5 }, "2026-12-18");
    expect(rows.map((r) => r.code)).toEqual(["PL", "DE", "BE", "FI"]); // PL/DE tie 2027-01-01: more accounts first
    expect(rows[0].daysAway).toBe(14);
  });
});

describe("mandate query", () => {
  let db: Db;
  beforeAll(async () => {
    db = await createDb({ pgliteDir: "memory" });
    const a = await db.insert(S.accounts).values([1, 2, 3].map((i) => ({ name: `Acct ${i}`, nameKey: `acct ${i}` }))).returning({ id: S.accounts.id });
    await db.insert(S.accountLocations).values([
      { accountId: a[0].id, country: "FI", type: "hq" },
      { accountId: a[0].id, country: "PL", type: "subsidiary" },
      { accountId: a[1].id, country: "FI", type: "hq" },
      { accountId: a[1].id, country: "PL", type: "branch" },
      { accountId: a[2].id, country: "XX", type: "hq" },
    ]);
  });
  it("counts distinct accounts per country", async () => {
    expect(await accountCountsByCountry(db)).toEqual({ FI: 2, PL: 2, XX: 1 });
  });
  it("builds the strip from known countries only", async () => {
    const rows = await mandateStrip(db, new Date("2026-12-18T10:00:00Z"));
    expect(rows.map((r) => [r.code, r.accounts])).toEqual([["PL", 2], ["FI", 2]]);
  });
  it("bulk-updates accounts", async () => {
    const ids = (await db.select({ id: S.accounts.id }).from(S.accounts)).map((r) => r.id);
    expect(await bulkUpdateAccounts(db, ids, { starred: true, status: "engaged" })).toBe(3);
    const rows = await db.select().from(S.accounts);
    expect(rows.every((r) => r.starred && r.status === "engaged")).toBe(true);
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

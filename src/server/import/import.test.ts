import { beforeAll, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { eq } from "drizzle-orm";
import { createDb, type Db } from "../db/create";
import * as S from "../db/schema";
import { parseFile, previewFile, runImport, suggestMapping } from "./index";
import { nameKey, normalizeDomain, parseCountryList } from "../lib/normalize";

let db: Db;
beforeAll(async () => {
  db = await createDb({ pgliteDir: "memory" });
  await db.insert(S.teammates).values({ name: "Jussi Example", email: "jussi@gtmx.example", role: "Account Executive" });
});

const enc = (s: string) => new TextEncoder().encode(s);

describe("normalise", () => {
  it("cleans names, domains and countries", () => {
    expect(nameKey("Kuusi Logistiikka Oyj")).toBe("kuusi logistiikka");
    expect(nameKey("Rauta-Metalli Oy Ab")).toBe("rauta metalli");
    expect(normalizeDomain("https://www.Kuusi.example/fi/yritys")).toBe("kuusi.example");
    expect(normalizeDomain("mikko@kuusi.example")).toBe("kuusi.example");
    expect(normalizeDomain("not a site")).toBeNull();
    expect(parseCountryList("Puola; Germany, SE / nowhere")).toEqual(["PL", "DE", "SE"]);
  });
});

describe("parse", () => {
  it("reads semicolon CSV from Finnish Excel in Windows-1252", async () => {
    const latin1 = Uint8Array.from([..."Yritys;Verkkosivu;Henkilöstö\nPohja Oy;pohja.example;1 200\n"].map((c) => c.charCodeAt(0)));
    const s = await parseFile(latin1, "lista.csv");
    expect(s.headers).toEqual(["Yritys", "Verkkosivu", "Henkilöstö"]);
    expect(s.rows[0]).toEqual({ Yritys: "Pohja Oy", Verkkosivu: "pohja.example", Henkilöstö: "1 200" });
  });

  it("reads xlsx with a title row above the header", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Accounts");
    ws.addRow(["Target list Q1"]);
    ws.addRow(["Company", "Website", "Countries"]);
    ws.addRow(["Lumi Energia Oy", { text: "lumi.example", hyperlink: "https://lumi.example" }, "DE; PL"]);
    const buf = await wb.xlsx.writeBuffer();
    const s = await parseFile(buf as ArrayBuffer, "list.xlsx");
    expect(s.headers).toEqual(["Company", "Website", "Countries"]);
    expect(s.rows).toEqual([{ Company: "Lumi Energia Oy", Website: "lumi.example", Countries: "DE; PL" }]);
  });

  it("suggests mappings from English and Finnish headers", () => {
    expect(suggestMapping(["Yritys", "Y-tunnus", "Toimiala", "Random"], "accounts")).toEqual({
      Yritys: "name",
      "Y-tunnus": "businessId",
      Toimiala: "industry",
      Random: "extra",
    });
    expect(suggestMapping(["Etunimi", "Sukunimi", "Sähköposti", "Titteli", "Company"], "contacts")).toEqual({
      Etunimi: "firstName",
      Sukunimi: "lastName",
      Sähköposti: "email",
      Titteli: "title",
      Company: "company",
    });
  });

  it("guesses the kind in preview", async () => {
    const p = await previewFile(enc("Name,Email,Title\nAnna,anna@x.example,CFO\n").buffer as ArrayBuffer, "people.csv");
    expect(p.kind).toBe("contacts");
    expect(p.totalRows).toBe(1);
  });
});

describe("import accounts", () => {
  const csv = [
    "Company,Website,Business ID,Employees,Country,Subsidiaries,Owner,Priority",
    "Kallio Rakennus Oy,https://www.kallio.example,1234567-8,1 500,Finland,Puola; Saksa,jussi@gtmx.example,A",
    "Kallio Rakennus Oyj,kallio.example,,,,Ruotsi,,", // duplicate by domain: merged
    "Tähti Kauppa Ab,,,250-999,FI,,,B",
    ",,,,,,,", // blank: dropped by parser
    "Metsä Data Oy,metsadata.example,,,,,,",
  ].join("\n");

  it("dedupes, merges and stores locations", async () => {
    const { rows, headers } = await parseFile(enc(csv), "q1.csv");
    const r = await runImport(db, "accounts", rows, suggestMapping(headers, "accounts"), "q1.csv");
    expect(r).toMatchObject({ totalRows: 4, inserted: 3, updated: 0, skipped: 1 });
    const [k] = await db.select().from(S.accounts).where(eq(S.accounts.nameKey, "kallio rakennus"));
    expect(k.domains).toEqual(["kallio.example"]);
    expect(k.businessId).toBe("1234567-8");
    expect(k.employeeCount).toBe(1500);
    expect(k.sizeBand).toBe("1000-4999");
    expect(k.ownerId).not.toBeNull();
    expect(k.extra).toEqual({ Priority: "A" });
    const locs = await db.select().from(S.accountLocations).where(eq(S.accountLocations.accountId, k.id));
    expect(locs.map((l) => `${l.type}:${l.country}`).sort()).toEqual(["hq:FI", "subsidiary:DE", "subsidiary:PL", "subsidiary:SE"]);
    const [t] = await db.select().from(S.accounts).where(eq(S.accounts.nameKey, "tähti kauppa"));
    expect(t.sizeBand).toBe("250-999");
  });

  it("re-importing updates instead of duplicating, and never overwrites", async () => {
    await db.update(S.accounts).set({ industry: "Construction" }).where(eq(S.accounts.nameKey, "kallio rakennus"));
    const again = "Company,Website,Industry\nKallio Rakennus,kallio.example,Real estate\nTähti Kauppa Ab,tahti.example,Retail\n";
    const { rows, headers } = await parseFile(enc(again), "q1b.csv");
    const r = await runImport(db, "accounts", rows, suggestMapping(headers, "accounts"), "q1b.csv");
    expect(r).toMatchObject({ inserted: 0, updated: 2 });
    const [k] = await db.select().from(S.accounts).where(eq(S.accounts.nameKey, "kallio rakennus"));
    expect(k.industry).toBe("Construction");
    const [t] = await db.select().from(S.accounts).where(eq(S.accounts.nameKey, "tähti kauppa"));
    expect(t.domains).toEqual(["tahti.example"]);
    expect(t.industry).toBe("Retail");
  });

  it("rejects a mapping without a company name", async () => {
    await expect(runImport(db, "accounts", [{ A: "x" }], { A: "industry" }, "bad.csv")).rejects.toThrow(/Company name/);
  });
});

describe("import contacts", () => {
  it("links by email domain, creates missing accounts, dedupes by email", async () => {
    const csv = [
      "Etunimi;Sukunimi;Sähköposti;Titteli;Yritys",
      "Mikko;Virtanen;Mikko.Virtanen@kallio.example;Talousjohtaja;",
      "Päivi;Mäkinen;paivi@uusi.example;Head of Tax;Uusi Yhtiö Oy",
      "Mikko;Virtanen;mikko.virtanen@kallio.example;;",
      "Liisa;Laine;not-an-email;CFO;Uusi Yhtiö Oy",
    ].join("\n");
    const { rows, headers } = await parseFile(enc(csv), "people.csv");
    const r = await runImport(db, "contacts", rows, suggestMapping(headers, "contacts"), "people.csv");
    expect(r).toMatchObject({ totalRows: 4, inserted: 3, skipped: 1, accountsCreated: 1 });
    expect(r.errors.map((e) => e.row)).toEqual([5]);
    const [m] = await db.select().from(S.contacts).where(eq(S.contacts.email, "mikko.virtanen@kallio.example"));
    const [k] = await db.select().from(S.accounts).where(eq(S.accounts.nameKey, "kallio rakennus"));
    expect(m.accountId).toBe(k.id);
    expect(m.seniority).toBe("c_level");
    const [p] = await db.select().from(S.contacts).where(eq(S.contacts.email, "paivi@uusi.example"));
    const [l] = await db.select().from(S.contacts).where(eq(S.contacts.fullName, "Liisa Laine"));
    expect(p.accountId).not.toBeNull();
    expect(l.accountId).toBe(p.accountId);
  });

  it("records a job change on re-import", async () => {
    const csv = "Email,Title\nmikko.virtanen@kallio.example,CFO\n";
    const { rows, headers } = await parseFile(enc(csv), "people2.csv");
    const r = await runImport(db, "contacts", rows, suggestMapping(headers, "contacts"), "people2.csv");
    expect(r).toMatchObject({ inserted: 0, updated: 1 });
    const [m] = await db.select().from(S.contacts).where(eq(S.contacts.email, "mikko.virtanen@kallio.example"));
    expect(m.title).toBe("CFO");
    expect(m.extra).toMatchObject({ previousTitle: "Talousjohtaja" });
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db } from "../db/create";
import * as S from "../db/schema";
import { nameKey } from "../lib/normalize";
import { bandRange, bestFitForAccount, painMentioned, rankFit, scoreProduct, sizeMatches, type FitAccount, type ProductRow } from "./fit";
import { parseProductCsv, parseProducts, parseProductText } from "./import";
import { getObjectionAnswers, matchesType } from "./objections";
import { createProduct, importProducts, listProducts } from "./products";

const base = { id: "x", driverIds: [] as string[], triggers: [], whoItFits: null, pricingNotes: null, createdAt: new Date(), updatedAt: new Date(), isExample: false, industries: [], sizeBands: [], pains: [], links: [], countries: [], proofPoints: [], objections: [] };
const prod = (o: Partial<ProductRow>): ProductRow => ({ ...base, name: "P", oneLiner: "One.", ...o });
const acc: FitAccount = { industry: "Logistics", sizeBand: "250-999", countries: ["FI", "DE"], drivers: [{ id: "d-de", name: "Germany e-invoicing", countries: ["DE"] }], texts: ["Finance team still keys supplier invoices by hand, month-end close takes ten days."] };

describe("fit scoring", () => {
  it("parses size bands and overlaps ranges", () => {
    expect(bandRange("<50")).toEqual([0, 49]);
    expect(bandRange("5000+")).toEqual([5000, Infinity]);
    expect(bandRange("250\u2013999")).toEqual([250, 999]);
    expect(sizeMatches(["1000-4999", "250-999"], { sizeBand: "250-999" })).toBe(true);
    expect(sizeMatches(["5000+"], { employeeCount: 300 })).toBe(false);
  });

  it("matches pains by stems in notes", () => {
    expect(painMentioned("Manual invoice keying", ["keys supplier invoices by hand; invoice keying is slow"])).toBe(true);
    expect(painMentioned("Unclear mandate deadlines", ["likes football"])).toBe(false);
  });

  it("ranks the product that fits industry, size, driver and pains, and explains why", () => {
    const good = prod({ name: "Good", industries: ["Logistics"], sizeBands: ["250-999"], countries: ["DE"], pains: ["month-end close takes too long"] });
    const meh = prod({ name: "Meh", industries: ["Retail"], sizeBands: ["5000+"], countries: ["SE"] });
    const [first, second] = rankFit([meh, good], acc);
    expect(first.product.name).toBe("Good");
    expect(first.score).toBeGreaterThan(second.score);
    expect(first.explanation).toMatch(/business driver applies in DE/);
    expect(first.explanation).toMatch(/logistics/);
    expect(first.explanation).toMatch(/month-end close/);
    expect(second.score).toBe(0);
    expect(scoreProduct(meh, acc).explanation).toBe("No specific match yet");
  });

  it("a product linked to a driver that applies to the account ranks first and says which", () => {
    const linked = prod({ name: "Linked", driverIds: ["d-de"] });
    const country = prod({ name: "Country", countries: ["DE"] });
    const [first] = rankFit([country, linked], acc);
    expect(first.product.name).toBe("Linked");
    expect(first.explanation).toBe("It answers Germany e-invoicing");
  });

  it("bestFitForAccount skips examples and zero fits", async () => {
    const db = await createDb({ pgliteDir: "memory" });
    const [a] = await db.insert(S.accounts).values({ name: "Fit Oy", nameKey: nameKey("Fit Oy"), industry: "Logistics", hqCountry: "FI", sizeBand: "250-999" }).returning();
    await db.insert(S.accountLocations).values({ accountId: a.id, country: "DE", type: "subsidiary" });
    await db.insert(S.drivers).values({ name: "Germany e-invoicing", category: "regulation", countries: ["DE"], date: "2099-01-01" });
    await db.insert(S.products).values({ name: "Fake", oneLiner: "x", isExample: true, industries: ["Logistics"], countries: ["DE"] });
    expect(await bestFitForAccount(db, a.id)).toBeNull();
    await db.insert(S.products).values({ name: "Real", oneLiner: "y", industries: ["Logistics"], countries: ["DE"] });
    const fit = await bestFitForAccount(db, a.id);
    expect(fit?.product.name).toBe("Real");
    await db.$close?.();
  });
});

describe("import parsing", () => {
  it("parses CSV with list cells, objections and bad rows", () => {
    const csv = [
      "name,one_liner,industries,sizes,countries,pains,proof_points,objections,links",
      '"Alpha","Does a thing","Logistics;Retail","250-999;5000+","de;France","Manual keying;Late close","Finnish logistics group cut AP keying 70%","Too expensive => Pays back in 9 months|Already have a vendor -> It sits on top","https://a.example;not a link"',
      ",no name,,,,,,,",
      "Beta,,,,,,,,",
    ].join("\n");
    const r = parseProductCsv(csv);
    expect(r.products).toHaveLength(1);
    const p = r.products[0];
    expect(p.industries).toEqual(["Logistics", "Retail"]);
    expect(p.sizeBands).toEqual(["250-999", "5000+"]);
    expect(p.countries).toEqual(["DE", "FR"]);
    expect(p.proofPoints).toEqual(["Finnish logistics group cut AP keying 70%"]);
    expect(p.objections).toEqual([
      { objection: "Too expensive", answer: "Pays back in 9 months" },
      { objection: "Already have a vendor", answer: "It sits on top" },
    ]);
    expect(p.links).toEqual(["https://a.example"]);
    expect(r.errors.map((e) => e.row)).toEqual([3, 4]);
  });

  it("parses labelled pasted text, several products", () => {
    const t = `Name: Alpha
One-liner: Reads invoices.
Industries: Logistics; Retail
Size: 250-999
Countries: FI, SE
Pain:
- Manual keying
- Late close
Proof points:
- Finnish logistics group cut AP keying 70%
Objections: Too pricey => Pays back fast
---
Name: Beta
One-liner: Checks deadlines.`;
    const r = parseProductText(t);
    expect(r.errors).toEqual([]);
    expect(r.products.map((p) => p.name)).toEqual(["Alpha", "Beta"]);
    expect(r.products[0].pains).toEqual(["Manual keying", "Late close"]);
    expect(r.products[0].countries).toEqual(["FI", "SE"]);
    expect(r.products[0].objections[0].answer).toBe("Pays back fast");
  });

  it("parses bare text and picks the format automatically", () => {
    const r = parseProducts("Gamma\nOne sentence.\n- Proof one\n- Proof two");
    expect(r.products[0]).toMatchObject({ name: "Gamma", oneLiner: "One sentence.", proofPoints: ["Proof one", "Proof two"] });
    expect(parseProducts("name,one_liner\nA,B").products[0].name).toBe("A");
    expect(parseProducts("").errors).toHaveLength(1);
  });
});

describe("library storage and objections", () => {
  let db: Db;
  beforeAll(async () => {
    db = await createDb({ pgliteDir: "memory" });
  });
  afterAll(async () => {
    await db.$close?.();
  });

  it("seeds three examples when empty, and the first real product retires them", async () => {
    const rows = await listProducts(db);
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.isExample)).toBe(true);
    expect(await listProducts(db)).toHaveLength(3);
    const r = parseProductText("Name: Real\nOne-liner: Real thing.\nObjections: Price is too high => We charge per document\n---\nName: Two\nOne-liner: Other.\nObjections: Not now, timing is wrong => The deadline is fixed; the work takes four weeks");
    expect(await importProducts(db, r.products)).toEqual({ created: 2, updated: 0 });
    const after = await listProducts(db);
    expect(after.map((p) => p.name).sort()).toEqual(["Real", "Two"]);
    expect(await importProducts(db, r.products)).toEqual({ created: 0, updated: 2 });
    expect(await listProducts(db)).toHaveLength(2);
  });

  it("retrieves objection answers by classifier type", async () => {
    expect(matchesType("Price is too high", "budget")).toBe(true);
    expect(matchesType("Price is too high", "timing")).toBe(false);
    const budget = await getObjectionAnswers(db, "budget");
    expect(budget.map((h) => h.answer)).toEqual(["We charge per document"]);
    const timing = await getObjectionAnswers(db, "timing");
    expect(timing[0].productName).toBe("Two");
    expect((await getObjectionAnswers(db, "other")).length).toBe(2);
    expect(await getObjectionAnswers(db, "wrong_person")).toEqual([]);
  });

  it("orders answers by fit to the account", async () => {
    await createProduct(db, { ...parseProductText("Name: Logi\nOne-liner: z.").products[0], industries: ["Logistics"], objections: [{ objection: "Too expensive", answer: "Logistics answer" }] });
    const [a] = await db.insert(S.accounts).values({ name: "L Oy", nameKey: nameKey("L Oy"), industry: "Logistics" }).returning();
    const hits = await getObjectionAnswers(db, "budget", a.id);
    expect(hits[0].answer).toBe("Logistics answer");
    expect(hits).toHaveLength(2);
  });
});

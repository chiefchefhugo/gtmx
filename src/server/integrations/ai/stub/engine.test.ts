import { describe, expect, it } from "vitest";
import { countWords } from "../../../drafting/constants";
import { evaluateDraft, opening, passes } from "../../../drafting/gate";
import { mandateDrivers } from "../../../drivers/presets/eu-einvoicing";
import { LINKEDIN_MAX } from "../writing-rules";
import type { DraftInput } from "../types";
import { stubAi } from "../stub";
import { FACT_DEFS, makeClaim } from "./facts";
import { FI_ALLOWED } from "./glossary";

const PRODUCTS: DraftInput["products"] = [
  { name: "E-Invoicing Hub", oneLiner: "One connection for sending and receiving structured e-invoices across every country you operate in.", proofPoints: ["Typical go-live for a new country in 6 to 8 weeks", "Reduces manual invoice handling by 60-80% in pilot groups"] },
  { name: "Peppol Access Point", oneLiner: "Certified Peppol access point for sending and receiving invoices and orders, hosted in the EU.", proofPoints: ["Onboarding in under two weeks", "99.9% monthly availability over the past year"] },
  { name: "Mandate Compliance Pack", oneLiner: "A readiness assessment and phased delivery plan for upcoming e-invoicing mandates, country by country.", proofPoints: ["Country-by-country readiness score in four weeks"] },
];
const PARAMS = { n: "412", erp: "SAP S/4HANA", c: "Poland", city: "Tallinn", month: "March", year: "2026", k: "4", old: "SAP ECC", new: "SAP S/4HANA", q: "Q3", pct: "14", m: "25", kind: "factory" };
const ANGLES = ["driver", "peer_proof", "ap_pain", "erp", "follow_up", "objection"];
const DRIVERS = mandateDrivers().filter((d) => d.date && Date.parse(d.date) > Date.now()).slice(0, 3);

/** English words that must never show up in a Finnish draft (product names and acronyms are allowed). */
const EN_DENY = new Set("the and with for your you from that this is are has have will would call next week note proof why now opener close question ask objection reply thanks thank short email best hello hi team company idea specific more less about which what when where how who whose can could should".split(" "));

function input(i: number, language: "en" | "fi", channel: DraftInput["channel"], angle: string | undefined, variation: number): DraftInput {
  const defs = [FACT_DEFS[i % 16], FACT_DEFS[(i * 3 + 5) % 16], FACT_DEFS[(i * 7 + 2) % 16]].filter((d) => d.key !== "annual_report_legacy");
  const facts = defs.map((d, k) => ({ id: `f${i}-${k}`, claim: makeClaim(d.key, PARAMS) }));
  const dr = DRIVERS[i % DRIVERS.length];
  if (i % 2 === 0) facts.push({ id: `driver:${i}`, claim: `Has an entity in ${dr.name.split(" ")[0]}, where ${dr.name} takes effect on ${new Date(dr.date ?? "2027-01-01").getUTCDate()} ${new Date(dr.date ?? "2027-01-01").toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}.` });
  return {
    accountId: `acc-${i}`,
    accountName: ["Kuusi Logistiikka", "Aalto Energia", "Koivu Group"][i % 3],
    contactName: ["Mikko Virtanen", "Anna Korhonen", "Satu Laine"][i % 3],
    language,
    channel,
    styleCard: "- Sign-off: \"Best\".",
    facts,
    memory: i % 5 === 0 ? ["Asked to come back in January after the budget round."] : [],
    doNotRepeat: [],
    products: [PRODUCTS[i % 3]],
    angle,
    drivers: i % 2 === 0 ? [{ name: dr.name, label: "Mandate", date: dr.date ?? null, countries: dr.countries, countryName: "Germany" }] : [],
    pastInteractions: angle === "follow_up" ? [{ id: "p1", date: "2026-11-02", channel: "email", direction: "outbound", summary: "Sent note" }] : [],
    senderName: "Hugo",
    variation,
  };
}

describe("simulated writer quality harness", () => {
  const cases: { i: number; language: "en" | "fi"; channel: DraftInput["channel"]; angle: string | undefined }[] = [];
  for (let i = 0; i < 40; i++) {
    for (const language of ["en", "fi"] as const) {
      cases.push({ i, language, channel: (["email", "email", "linkedin", "call"] as const)[i % 4], angle: i % 7 === 6 ? undefined : ANGLES[i % ANGLES.length] });
    }
  }

  it("writes 200+ drafts that pass the gate, in clean Finnish, within limits", async () => {
    let n = 0;
    for (const c of cases) {
      const outs: string[] = [];
      for (let v = 0; v < 3; v++) {
        const inp = input(c.i, c.language, c.channel, c.angle, v);
        const out = await stubAi.draft(inp);
        if (out.status !== "ok") throw new Error(`needs research: ${JSON.stringify(c)} ${out.missing}`);
        n++;
        const label = `${c.language}/${c.channel}/${c.angle}/${c.i}/v${v}`;
        expect(out.model, label).toBe("simulated");
        expect(out.body, label).not.toMatch(/\[STUB|undefined|\{|\}/);
        expect(out.body, label).not.toContain("!");
        const q = evaluateDraft(out.body, { facts: inp.facts, recentOpenings: [] });
        expect(passes(q), `${label}: ${q.reasons.join("; ")}\n${out.body}`).toBe(true);
        if (c.channel === "linkedin") expect(out.body.length, label).toBeLessThanOrEqual(LINKEDIN_MAX);
        if (c.channel === "email") {
          expect(countWords(out.body), `${label}\n${out.body}`).toBeGreaterThanOrEqual(45);
          expect(countWords(out.body), label).toBeLessThanOrEqual(135);
        }
        if (c.language === "fi") {
          const bad = out.body
            .split(/[^\p{L}\p{N}-]+/u)
            .map((w) => w.toLowerCase())
            .filter((w) => EN_DENY.has(w) && !FI_ALLOWED.has(w));
          expect(bad, `${label}\n${out.body}`).toEqual([]);
        }
        outs.push(opening(out.body, 2));
      }
      for (let k = 1; k < outs.length; k++) expect(outs[k], `${c.language}/${c.i}: consecutive openings`).not.toBe(outs[k - 1]);
    }
    expect(n).toBeGreaterThanOrEqual(200);
  });

  it("is deterministic and avoids openings it is told to avoid", async () => {
    const a = await stubAi.draft(input(3, "en", "email", "driver", 0));
    const b = await stubAi.draft(input(3, "en", "email", "driver", 0));
    expect(a).toEqual(b);
    if (a.status !== "ok") throw new Error();
    const c = await stubAi.draft({ ...input(3, "en", "email", "driver", 0), avoidOpenings: [opening(a.body, 1)] });
    if (c.status !== "ok") throw new Error();
    expect(opening(c.body, 1)).not.toBe(opening(a.body, 1));
  });
});

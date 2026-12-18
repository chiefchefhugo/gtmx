import { describe, expect, it } from "vitest";
import { evaluateDraft, findCliches, groundedFacts, jaccard, maxSimilarity, mentionsFact, opening, shingles } from "./gate";
import { parseFollowUp, presetDate } from "./followup";
import { fingerprint } from "./fingerprint";
import { countWords, readingTime } from "./constants";

const facts = [
  { id: "f1", claim: "Has a subsidiary in DE, where an e-invoicing mandate takes effect in the next 24 months." },
  { id: "f2", claim: "Careers page lists ERP roles mentioning SAP S/4HANA." },
];

describe("opening extraction", () => {
  it("skips the greeting and sign-off, keeps two sentences", () => {
    const body = "Hi Anna,\n\nYour German subsidiary must issue e-invoices from 2027. That is 12 months away. We can help.\n\nBest,\nHugo";
    expect(opening(body)).toBe("Your German subsidiary must issue e-invoices from 2027. That is 12 months away.");
  });
  it("treats call-script lines as sentences", () => {
    expect(opening("Opener: Hi, it's Hugo calling about SAP\n- Why now: deadline")).toContain("SAP");
  });
});

describe("similarity", () => {
  it("shingle Jaccard is 1 for identical text and 0 for disjoint text", () => {
    const a = shingles("the mandate takes effect next year");
    expect(jaccard(a, shingles("The mandate takes effect, next year!"))).toBe(1);
    expect(jaccard(a, shingles("completely different words here today"))).toBe(0);
  });
  it("finds the closest recent opening", () => {
    const r = maxSimilarity("The Germany e-invoicing mandate takes effect on 1 January and you have a subsidiary there", [
      "Peppol connectivity is coming for public buyers",
      "The Germany e-invoicing mandate takes effect on 1 January, and Acme has a subsidiary there",
    ]);
    expect(r.index).toBe(1);
    expect(r.score).toBeGreaterThan(0.5);
  });
});

describe("clichés", () => {
  it("catches English and Finnish clichés regardless of case and punctuation", () => {
    expect(findCliches("Hi,\n\nI HOPE this finds you well! Just checking in.")).toEqual(["I hope this finds you well", "just checking in"]);
    expect(findCliches("Hei,\n\nToivottavasti voit hyvin. Kunhan kyselen.")).toEqual(["toivottavasti voit hyvin", "kunhan kyselen"]);
    expect(findCliches("Let's touch base next week")).toEqual(["touch base"]);
  });
  it("includes the voice profile's banned phrases and ignores clean text", () => {
    expect(findCliches("Per the deadline, synergy", ["per the deadline"])).toEqual(["per the deadline"]);
    expect(findCliches("Your Polish entity moves to KSeF in January.")).toEqual([]);
  });
});

describe("fact in opening", () => {
  it("matches by shared content words", () => {
    expect(mentionsFact("I saw your careers page lists ERP roles", facts[1].claim)).toBe(true);
  });
  it("matches by anchors across languages (country names, product names)", () => {
    expect(mentionsFact("Saksassa toimiva tytäryhtiönne joutuu muutokseen.", facts[0].claim)).toBe(true);
    expect(mentionsFact("Moving to S/4HANA is a big project.", facts[1].claim)).toBe(true);
  });
  it("only counts the first two sentences", () => {
    const body = "Hi Anna,\n\nWe help finance teams. Many groups struggle with invoices. Your subsidiary in Germany faces a mandate.\n\nBest";
    expect(groundedFacts(body, facts)).toEqual([]);
    expect(groundedFacts("Hi,\n\nYour subsidiary in Germany faces the mandate soon.", facts)).toEqual(["f1"]);
  });
});

describe("evaluateDraft", () => {
  it("passes a unique, grounded, clean draft and counts words", () => {
    const q = evaluateDraft("Hi Anna,\n\nYour subsidiary in Germany faces the e-invoicing mandate. Would a call help?\n\nBest,\nHugo\n\n[STUB DRAFT]", {
      facts,
      recentOpenings: ["Peppol connectivity for suppliers is becoming common."],
      threshold: 0.45,
    });
    expect(q).toMatchObject({ unique: true, grounded: true, clean: true, reasons: [] });
    expect(q.words).toBe(16);
  });
  it("reports every failure with a reason", () => {
    const sent = "Hi Bo,\n\nI hope this finds you well. We help groups go live on time.\n\nBest";
    const q = evaluateDraft("Hi Anna,\n\nI hope this finds you well. We help groups go live on time.", { facts, recentOpenings: [sent], threshold: 0.45 });
    expect(q.unique).toBe(false);
    expect(q.grounded).toBe(false);
    expect(q.clean).toBe(false);
    expect(q.reasons).toHaveLength(3);
    expect(q.closestOpening).toContain("We help groups");
  });
});

describe("follow-up dates", () => {
  const now = new Date("2026-12-18T10:00:00Z"); // a Friday
  it("presets skip weekends", () => {
    expect(presetDate("3d", now)).toBe("2026-12-21"); // Monday 21st (3 days = Monday)
    expect(presetDate("1w", now)).toBe("2026-12-25");
    expect(presetDate("2w", now)).toBe("2027-01-01");
  });
  it("parses typed dates", () => {
    expect(parseFollowUp("Jan 2027", now)).toBe("2027-01-04"); // first Monday
    expect(parseFollowUp("tammikuu 2027", now)).toBe("2027-01-04");
    expect(parseFollowUp("15 Jan 2027", now)).toBe("2027-01-15");
    expect(parseFollowUp("2027-03-02", now)).toBe("2027-03-02");
    expect(parseFollowUp("15.2.2027", now)).toBe("2027-02-15");
    expect(parseFollowUp("march", now)).toBe("2027-03-01");
    expect(parseFollowUp("3 weeks", now)).toBe("2027-01-08");
    expect(parseFollowUp("yesterday", now)).toBeNull();
    expect(parseFollowUp("2026-01-01", now)).toBeNull();
  });
});

describe("fingerprint", () => {
  it("captures opener type, CTA and proof point", () => {
    const fp = fingerprint("Hi Anna,\n\nThe Germany mandate applies from 1 January 2027. Go-live takes 6 to 8 weeks.\n\nWould a call help?\n\nBest,\nHugo", "mandate");
    expect(fp.openerType).toBe("deadline");
    expect(fp.callToAction).toBe("Would a call help?");
    expect(fp.proofPoint).toBe("Go-live takes 6 to 8 weeks.");
    expect(fp.phrases[0]).toContain("Germany mandate");
  });
});

describe("counts", () => {
  it("ignores the stub marker", () => {
    expect(countWords("One two three [STUB DRAFT]")).toBe(3);
    expect(readingTime(115)).toBe("30 s read");
  });
});

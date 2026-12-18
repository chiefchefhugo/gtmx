import { describe, expect, it } from "vitest";
import type { OwnerBrief } from "@/server/queries/briefs";
import { briefFilename, briefToMarkdown, briefToText } from "./format";

const brief: OwnerBrief = {
  owner: { id: "1", name: "Anna Example", role: "Senior AE" },
  period: { kind: "2w", from: "2026-12-04T12:00:00.000Z", to: "2026-12-18T12:00:00.000Z" },
  totalAccounts: 5,
  accounts: [
    {
      id: "a",
      name: "Acme Oy",
      status: "engaged",
      hqCountry: "FI",
      interactionCount: 8,
      interactions: [{ id: "i", at: "2026-12-15T10:00:00.000Z", channel: "email", direction: "inbound", subject: "Pricing", summary: "Asked for\n pricing" }],
      opportunities: [{ id: "o", stage: "proposal", meetingAt: "2026-12-10T09:00:00.000Z", nextStep: null, updatedAt: "2026-12-12T09:00:00.000Z", changedInPeriod: true }],
      requests: [{ id: "r", title: "Find finance lead", status: "open", dueAt: "2026-12-20T00:00:00.000Z", fromName: "Anna Example" }],
      nextSteps: [{ title: "Send case study", dueAt: "2026-12-23T09:00:00.000Z", kind: "task" }],
    },
  ],
};

describe("brief export", () => {
  it("plain text reads as an email", () => {
    const t = briefToText(brief);
    expect(t.startsWith("Hi Anna,")).toBe(true);
    expect(t).toContain("ACME OY");
    expect(t).toContain("15 Dec Email (in): Asked for pricing");
    expect(t).toContain("and 7 more");
    expect(t).toContain("Proposal, meeting 10 Dec, stage changed 12 Dec");
    expect(t).toContain("Find finance lead (Open, due 20 Dec)");
    expect(t).toContain("Send case study (23 Dec)");
    expect(t.trimEnd().endsWith("Hugo")).toBe(true);
    expect(t).not.toContain("**");
  });
  it("markdown has headings and bold labels", () => {
    const m = briefToMarkdown(brief);
    expect(m).toContain("# Account update for Anna Example");
    expect(m).toContain("## Acme Oy");
    expect(m).toContain("**Next steps**");
    expect(m).toContain("- Send case study (23 Dec)");
    expect(m.endsWith("\n")).toBe(true);
  });
  it("handles an empty brief and builds a filename", () => {
    const empty = { ...brief, accounts: [] };
    expect(briefToText(empty)).toContain("No activity");
    expect(briefFilename(brief)).toBe("brief-anna-example-2026-12-04-2026-12-18.md");
  });
});

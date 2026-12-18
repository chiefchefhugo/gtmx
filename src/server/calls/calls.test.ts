import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createDb, type Db } from "../db/create";
import { installPreset } from "../drivers/store";
import * as S from "../db/schema";
import { nameKey } from "../lib/normalize";
import { stubM365 } from "../integrations/m365/stub";
import type { CalendarEvent, M365Provider } from "../integrations/m365/types";
import { createOpportunity, updateOpportunity } from "../queries/pipeline";
import { getAccountStageHistory, getOpportunityHistory } from "../queries/stageHistory";
import { getPreCallBrief, suggestOpener } from "./brief";
import { logCall } from "./log";
import { syncMeetings } from "./meetings";
import { londonToUtc, parseCallTranscript } from "./parse";

let db: Db;
beforeAll(async () => {
  db = await createDb({ pgliteDir: "memory" });
});
afterAll(async () => {
  await db.$close?.();
});

const NOW = new Date("2026-12-18T12:00:00Z");

async function mkAccount(name: string, domain?: string) {
  const [a] = await db.insert(S.accounts).values({ name, nameKey: nameKey(name + Math.random()), domains: domain ? [domain] : [], hqCountry: "FI" }).returning();
  return a;
}
async function mkContact(accountId: string, fullName: string, email: string, extra: Partial<typeof S.contacts.$inferInsert> = {}) {
  const [c] = await db.insert(S.contacts).values({ accountId, fullName, firstName: fullName.split(" ")[0], email, ...extra }).returning();
  return c;
}

describe("parseCallTranscript", () => {
  it("voicemail with a reconnect date", () => {
    const p = parseCallTranscript("Left a voicemail for Aino. She is away, try again after the summer.", NOW);
    expect(p.outcome).toBe("voicemail");
    expect(p.keyDate?.date).toBe("2027-08-15");
    expect(p.keyDate?.phrase.toLowerCase()).toContain("after the summer");
    expect(p.stage).toBeNull();
  });

  it("no answer", () => {
    expect(parseCallTranscript("Called twice, no answer.", NOW).outcome).toBe("no_answer");
    expect(parseCallTranscript("Ei vastannut, soitan huomenna uudelleen.", NOW).outcome).toBe("no_answer");
  });

  it("meeting booked gives a meeting date and time, not a key date, and stage booked", () => {
    const p = parseCallTranscript("Great chat, keen on a demo. Booked a meeting on 12 January at 14:30. I will send the Peppol overview.", NOW);
    expect(p.outcome).toBe("meeting_booked");
    expect(p.meeting).toEqual({ date: "2027-01-12", time: "14:30" });
    expect(p.keyDate).toBeNull();
    expect(p.stage).toBe("booked");
    expect(p.nextStep).toMatch(/Send the Peppol overview/);
  });

  it("connected, interested, wants a proposal", () => {
    const p = parseCallTranscript("Spoke to the CFO. Interested, wants a proposal. I'll send pricing by Friday.", NOW);
    expect(p.outcome).toBe("connected");
    expect(p.stage).toBe("proposal");
    expect(p.summary.length).toBeGreaterThan(0);
  });

  it("Finnish booking", () => {
    const p = parseCallTranscript("Puhuttiin Ainon kanssa. Sovittiin tapaaminen 12.1.2027 klo 10.", NOW);
    expect(p.outcome).toBe("meeting_booked");
    expect(p.meeting).toEqual({ date: "2027-01-12", time: "10:00" });
  });

  it("London wall time converts through BST", () => {
    expect(londonToUtc("2027-01-12", "14:30").toISOString()).toBe("2027-01-12T14:30:00.000Z");
    expect(londonToUtc("2027-07-12", "14:30").toISOString()).toBe("2027-07-12T13:30:00.000Z");
  });
});

describe("stage history", () => {
  it("records creation and each stage change, not no-ops", async () => {
    const acc = await mkAccount("History Oy");
    const opp = await createOpportunity(db, { accountId: acc.id });
    await updateOpportunity(db, opp.id, { nextStep: "Send deck" });
    await updateOpportunity(db, opp.id, { stage: "held" }, { reason: "Met on site" });
    await updateOpportunity(db, opp.id, { stage: "held", nextStep: "x" });
    await updateOpportunity(db, opp.id, { stage: "won", closedReason: "Signed" });
    const h = await getOpportunityHistory(db, opp.id);
    expect(h.map((r) => [r.fromStage, r.toStage])).toEqual([
      [null, "booked"],
      ["booked", "held"],
      ["held", "won"],
    ]);
    expect(h[1].reason).toBe("Met on site");
    expect(h[2].reason).toBe("Signed");
    expect((await getAccountStageHistory(db, acc.id)).length).toBe(3);
  });
});

describe("logCall", () => {
  it("meeting booked saves interaction, memory, task and a booked opportunity with history", async () => {
    const acc = await mkAccount("Booked Oy");
    const c = await mkContact(acc.id, "Aino Virtanen", "aino@booked.example");
    const r = await logCall(db, {
      accountId: acc.id,
      contactId: c.id,
      outcome: "meeting_booked",
      summary: "Keen on a demo.",
      nextStep: "Send the Peppol overview",
      meeting: { date: "2027-01-12", time: "14:30" },
      occurredAt: NOW,
    });
    expect(r.interaction.channel).toBe("call");
    expect(r.opportunity?.stage).toBe("booked");
    expect(r.opportunity?.meetingAt?.toISOString()).toBe("2027-01-12T14:30:00.000Z");
    expect(r.taskId).toBeTruthy();
    const mem = await db.select().from(S.accountMemory).where(eq(S.accountMemory.accountId, acc.id));
    expect(mem[0].entry).toContain("meeting_booked");
    expect((await getOpportunityHistory(db, r.opportunity!.id)).length).toBe(1);
    const [a] = await db.select().from(S.accounts).where(eq(S.accounts.id, acc.id));
    expect(a.lastTouchAt?.getTime()).toBe(NOW.getTime());
  });

  it("voicemail with a key date, no opportunity; stage moves forward only", async () => {
    const acc = await mkAccount("Later Oy");
    const r = await logCall(db, { accountId: acc.id, outcome: "voicemail", summary: "Left a message.", keyDate: { date: "2027-08-15" }, occurredAt: NOW });
    expect(r.keyDateId).toBeTruthy();
    expect(r.opportunity).toBeNull();
    const first = await logCall(db, { accountId: acc.id, outcome: "connected", summary: "Wants pricing.", stage: "proposal", occurredAt: NOW });
    const again = await logCall(db, { accountId: acc.id, outcome: "meeting_booked", summary: "Booked.", meeting: { date: "2027-02-01" }, occurredAt: NOW });
    expect(again.opportunity?.id).toBe(first.opportunity?.id);
    expect(again.opportunity?.stage).toBe("proposal");
  });

  it("rejects a contact from another account", async () => {
    const a = await mkAccount("A Oy");
    const b = await mkAccount("B Oy");
    const c = await mkContact(b.id, "Other Person", "other@b.example");
    await expect(logCall(db, { accountId: a.id, contactId: c.id, outcome: "connected", summary: "x" })).rejects.toMatchObject({ status: 400 });
  });
});

describe("syncMeetings", () => {
  const ev = (id: string, startIso: string, endIso: string, attendee: string, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
    id,
    subject: "Intro",
    start: startIso,
    end: endIso,
    attendees: [
      { address: "hugo@gtmx.example" },
      { address: attendee },
    ],
    ...extra,
  });
  const provider = (events: CalendarEvent[]): Pick<M365Provider, "me" | "listEvents"> => ({
    me: stubM365.me,
    listEvents: async () => events,
  });
  const window = { start: new Date("2026-12-01T00:00:00Z"), end: new Date("2027-02-01T00:00:00Z"), now: NOW };

  it("creates booked for a future meeting, moves to held after it ends, idempotent by event id", async () => {
    const acc = await mkAccount("Cal Oy");
    await mkContact(acc.id, "Jari Cal", "jari@cal.example");
    const future = ev("evt-1", "2026-12-22T10:00:00Z", "2026-12-22T10:30:00Z", "Jari@Cal.example");
    const r1 = await syncMeetings(db, provider([future]), window);
    expect(r1).toMatchObject({ events: 1, created: 1 });
    const r2 = await syncMeetings(db, provider([future]), window);
    expect(r2).toMatchObject({ created: 0, updated: 0, held: 0 });
    let opps = await db.select().from(S.opportunities).where(eq(S.opportunities.accountId, acc.id));
    expect(opps).toHaveLength(1);
    expect(opps[0].stage).toBe("booked");

    // Time passes.
    const later = { ...window, now: new Date("2026-12-23T08:00:00Z") };
    const r3 = await syncMeetings(db, provider([future]), later);
    expect(r3.held).toBe(1);
    const r4 = await syncMeetings(db, provider([future]), later);
    expect(r4).toMatchObject({ created: 0, updated: 0, held: 0 });
    opps = await db.select().from(S.opportunities).where(eq(S.opportunities.accountId, acc.id));
    expect(opps[0].stage).toBe("held");
    const hist = await getOpportunityHistory(db, opps[0].id);
    expect(hist.map((h) => h.toStage)).toEqual(["booked", "held"]);
    const meetings = await db.select().from(S.interactions).where(eq(S.interactions.accountId, acc.id));
    expect(meetings).toHaveLength(1);
    expect(meetings[0].channel).toBe("meeting");
  });

  it("reschedules, ignores internal, cancelled and unknown attendees, matches by domain", async () => {
    const acc = await mkAccount("Domain Oy", "domain.example");
    const events = [
      ev("evt-2", "2026-12-28T10:00:00Z", "2026-12-28T10:30:00Z", "someone@domain.example"),
      ev("evt-3", "2026-12-28T11:00:00Z", "2026-12-28T11:30:00Z", "nobody@unknown.example"),
      ev("evt-4", "2026-12-28T12:00:00Z", "2026-12-28T12:30:00Z", "colleague@gtmx.example"),
      ev("evt-5", "2026-12-28T13:00:00Z", "2026-12-28T13:30:00Z", "someone@domain.example", { isCancelled: true }),
    ];
    const r = await syncMeetings(db, provider(events), window);
    expect(r).toMatchObject({ created: 1, unmatched: 1, ignored: 2 });
    const moved = [{ ...events[0], start: "2026-12-29T10:00:00Z", end: "2026-12-29T10:30:00Z" }];
    expect(await syncMeetings(db, provider(moved), window)).toMatchObject({ created: 0, updated: 1 });
    const [o] = await db.select().from(S.opportunities).where(eq(S.opportunities.accountId, acc.id));
    expect(o.meetingAt?.toISOString()).toBe("2026-12-29T10:00:00.000Z");
  });

  it("adopts a booking logged by hand instead of duplicating it", async () => {
    const acc = await mkAccount("Manual Oy");
    await mkContact(acc.id, "Mia Manual", "mia@manual.example");
    await logCall(db, { accountId: acc.id, outcome: "meeting_booked", summary: "Booked", meeting: { date: "2026-12-30", time: "10:00" }, occurredAt: NOW });
    await syncMeetings(db, provider([ev("evt-6", "2026-12-30T10:00:00Z", "2026-12-30T10:30:00Z", "mia@manual.example")]), window);
    const opps = await db.select().from(S.opportunities).where(eq(S.opportunities.accountId, acc.id));
    expect(opps).toHaveLength(1);
    expect(opps[0].sourceEventId).toBe("evt-6");
  });

  it("the stub provider returns events with an external attendee", async () => {
    const now = new Date();
    const evs = await stubM365.listEvents(new Date(now.getTime() - 5 * 86_400_000).toISOString(), new Date(now.getTime() + 5 * 86_400_000).toISOString());
    expect(evs.length).toBeGreaterThan(0);
    expect(evs.every((e) => e.attendees.some((a) => !a.address.endsWith("@gtmx.example")))).toBe(true);
  });
});

describe("pre-call brief", () => {
  it("assembles who, why now, touches, open questions, opener and deal", async () => {
    await installPreset(db, "eu-einvoicing");
    const acc = await mkAccount("Brief Oy");
    await db.insert(S.accountLocations).values({ accountId: acc.id, country: "BE", type: "subsidiary" });
    const c = await mkContact(acc.id, "Eeva Brief", "eeva@brief.example", { title: "CFO", language: "fi", seniority: "c_level" });
    await db.insert(S.accountMemory).values({ accountId: acc.id, entry: "2026-11-01 Reply from Eeva [objection]: worried about ERP integration?" });
    await logCall(db, { accountId: acc.id, contactId: c.id, outcome: "meeting_booked", summary: "Booked demo.", nextStep: "Send the Peppol overview", meeting: { date: "2027-01-12", time: "10:00" }, occurredAt: NOW });
    const b = await getPreCallBrief(db, acc.id, { now: NOW });
    expect(b?.who?.name).toBe("Eeva Brief");
    expect(b?.who?.language).toBe("fi");
    expect(b?.whyNow.driver?.name).toBe("Belgium e-reporting");
    expect(b?.touches).toHaveLength(1);
    expect(b?.open.some((o) => o.includes("ERP"))).toBe(true);
    expect(b?.opportunity?.stage).toBe("booked");
    expect(b?.history).toHaveLength(1);
    expect(b?.opener).toContain("Send the Peppol overview");
    expect(await getPreCallBrief(db, "00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("opener falls back to the nearest driver, then a generic line", () => {
    const base = { firstName: "Aino", accountName: "Acme", language: "en" as const, agreedNextStep: null, keyDate: null, countries: ["FI"] };
    const driver = { id: "d1", name: "Belgium e-invoicing", label: "Regulation", phase: "B2B e-invoicing mandatory", date: "2027-01-01", daysAway: 14, confirmed: true };
    expect(suggestOpener({ ...base, driver })).toBe('Aino, Belgium e-invoicing (B2B e-invoicing mandatory) lands in January 2027. How is Acme preparing?');
    expect(suggestOpener({ ...base, driver: null })).toBe("Aino, what is top of the list for Acme this quarter?");
  });
});

import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { createDb, type Db } from "../db/create";
import * as S from "../db/schema";
import { getNoReply, londonBusinessDaysBetween, setNoReplyDays, snoozeNoReply, stopNoReply, threadKeyOf } from "./noreply";
import { ingestMessage } from "../mail/ingest";
import { assembleDraftInput } from "../drafting/assemble";
import { generateDraft } from "../drafting/pipeline";
import { draftUser } from "../integrations/ai/prompts";
import { rankSuggestions, DEFAULT_CONFIG, type ContactSignals } from "../scoring/next";
import { getDashboard } from "../queries/dashboard";

const ME = { email: "hugo@gtmx.example", tenantDomains: ["gtmx.example"] };
let db: Db;
let accountId: string;
let anna: string;
let n = 0;

// Fri 4 Dec 2026 10:00 London. Five business days later is Fri 11 Dec.
const SENT = new Date("2026-12-04T10:00:00Z");
const at = (iso: string) => new Date(iso);

async function sendTo(email: string, opts: { conv?: string | null; when?: Date; subject?: string } = {}) {
  const id = ++n;
  const out = await ingestMessage(
    db,
    {
      id: `n${id}`,
      internetMessageId: `<n${id}@test.example>`,
      conversationId: opts.conv === null ? "" : (opts.conv ?? `conv-${id}`),
      from: { address: ME.email },
      toRecipients: [{ name: "Anna Example", address: email }],
      ccRecipients: [],
      sentDateTime: (opts.when ?? SENT).toISOString(),
      subject: opts.subject ?? "KSeF and your Polish entities",
      uniqueBody: "Hi Anna,\n\nPoland's KSeF applies to your three entities from February. Would a short call help?\n\nBest,\nHugo",
      bodyPreview: "",
    },
    ME,
    opts.when ?? SENT,
  );
  return out as { interactionId: string };
}

async function reply(email: string, conv: string, when: Date, body = "Thanks, let me check internally.") {
  const id = ++n;
  return ingestMessage(
    db,
    { id: `r${id}`, internetMessageId: `<r${id}@test.example>`, conversationId: conv, from: { address: email }, toRecipients: [{ address: ME.email }], ccRecipients: [], sentDateTime: when.toISOString(), subject: "Re: KSeF", uniqueBody: body, bodyPreview: "" },
    ME,
    when,
  );
}

beforeAll(async () => {
  db = await createDb({ pgliteDir: "memory" });
  await db.insert(S.teammates).values({ name: "Hugo", email: ME.email, isMe: true });
});

beforeEach(async () => {
  await db.execute(sql`truncate accounts, contacts, interactions, followup_reminders, key_dates, opportunities, tasks, app_settings, account_memory cascade`);
  const [a] = await db.insert(S.accounts).values({ name: "Virta Oy", nameKey: "virta", domains: ["virta.example"] }).returning();
  accountId = a.id;
  const [c] = await db.insert(S.contacts).values({ accountId, fullName: "Anna Example", firstName: "Anna", email: "anna@virta.example" }).returning();
  anna = c.id;
  await db.insert(S.accountFacts).values({ accountId, claim: "Virta Oy has 3 entities in Poland.", source: "user" });
});

describe("London business days", () => {
  it("skips weekends", () => {
    expect(londonBusinessDaysBetween(SENT, at("2026-12-05T12:00:00Z"))).toBe(0); // Sat
    expect(londonBusinessDaysBetween(SENT, at("2026-12-07T09:00:00Z"))).toBe(1); // Mon
    expect(londonBusinessDaysBetween(SENT, at("2026-12-10T09:00:00Z"))).toBe(4); // Thu
    expect(londonBusinessDaysBetween(SENT, at("2026-12-11T09:00:00Z"))).toBe(5); // Fri
  });
  it("uses the London calendar day (late evening UTC in summer is the next day)", () => {
    // 23:30 UTC on Fri 3 Jul 2026 is 00:30 Sat in London.
    expect(londonBusinessDaysBetween(at("2026-07-03T23:30:00Z"), at("2026-07-06T09:00:00Z"))).toBe(1);
  });
});

describe("No reply", () => {
  it("appears after 5 business days, not before", async () => {
    await sendTo("anna@virta.example");
    expect(await getNoReply(db, at("2026-12-10T09:00:00Z"))).toHaveLength(0);
    const items = await getNoReply(db, at("2026-12-11T09:00:00Z"));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ contactId: anna, businessDays: 5, subject: "KSeF and your Polish entities" });
  });

  it("respects the global setting and the per-account override", async () => {
    await sendTo("anna@virta.example");
    await setNoReplyDays(db, 3);
    expect(await getNoReply(db, at("2026-12-09T09:00:00Z"))).toHaveLength(1);
    await db.update(S.accounts).set({ noReplyDays: 8 }).where(eq(S.accounts.id, accountId));
    expect(await getNoReply(db, at("2026-12-11T09:00:00Z"))).toHaveLength(0);
    expect(await getNoReply(db, at("2026-12-16T09:00:00Z"))).toHaveLength(1);
  });

  it("a reply clears it (in the thread or from the person); out-of-office does not", async () => {
    await sendTo("anna@virta.example", { conv: "t-1" });
    await reply("anna@virta.example", "t-1", at("2026-12-07T09:00:00Z"), "Automatic reply: out of office until Monday");
    expect(await getNoReply(db, at("2026-12-11T09:00:00Z"))).toHaveLength(1);
    await reply("anna@virta.example", "other-thread", at("2026-12-08T09:00:00Z"));
    expect(await getNoReply(db, at("2026-12-11T09:00:00Z"))).toHaveLength(0);
  });

  it("works without a conversation id (account + contact)", async () => {
    const o = await sendTo("anna@virta.example", { conv: null });
    const [item] = await getNoReply(db, at("2026-12-11T09:00:00Z"));
    expect(item.threadKey).toBe(threadKeyOf(null, anna));
    expect(item.interactionId).toBe(o.interactionId);
  });

  it("exclusions: unsubscribed, bounced, future key date, newer outbound, won/lost", async () => {
    const now = at("2026-12-11T09:00:00Z");
    await sendTo("anna@virta.example", { conv: "t-1" });
    // A newer email to the same person supersedes the older thread (and is itself too recent).
    await sendTo("anna@virta.example", { conv: "t-2", when: at("2026-12-09T10:00:00Z") });
    expect(await getNoReply(db, now)).toHaveLength(0);
    expect((await getNoReply(db, at("2026-12-16T10:00:00Z")))[0].threadKey).toBe("t-2");

    const later = at("2026-12-16T10:00:00Z");
    await db.insert(S.keyDates).values({ accountId, contactId: anna, date: "2027-01-15", reason: "Asked to reconnect in January" });
    expect(await getNoReply(db, later)).toHaveLength(0);
    await db.delete(S.keyDates);

    await db.insert(S.opportunities).values({ accountId, stage: "lost" });
    expect(await getNoReply(db, later)).toHaveLength(0);
    await db.delete(S.opportunities);

    await db.update(S.contacts).set({ status: "bounced" }).where(eq(S.contacts.id, anna));
    expect(await getNoReply(db, later)).toHaveLength(0);
    await db.update(S.contacts).set({ status: "active", doNotContact: true }).where(eq(S.contacts.id, anna));
    expect(await getNoReply(db, later)).toHaveLength(0);
  });

  it("not now from the contact excludes them", async () => {
    await sendTo("anna@virta.example", { conv: "t-1" });
    await db.insert(S.interactions).values({ accountId, channel: "email", direction: "inbound", occurredAt: at("2026-11-01T09:00:00Z"), category: "not_now" });
    const [i] = await db.select({ id: S.interactions.id }).from(S.interactions).where(eq(S.interactions.category, "not_now"));
    await db.insert(S.interactionContacts).values({ interactionId: i.id, contactId: anna, role: "from" });
    expect(await getNoReply(db, at("2026-12-11T09:00:00Z"))).toHaveLength(0);
  });

  it("snooze hides it for 3 days; stop hides it for good", async () => {
    const o = await sendTo("anna@virta.example", { conv: "t-1" });
    const now = at("2026-12-11T09:00:00Z");
    await snoozeNoReply(db, "t-1", o.interactionId, 3, now);
    expect(await getNoReply(db, at("2026-12-13T09:00:00Z"))).toHaveLength(0);
    expect(await getNoReply(db, at("2026-12-14T10:00:00Z"))).toHaveLength(1);
    await stopNoReply(db, "t-1", o.interactionId, now);
    expect(await getNoReply(db, at("2026-12-30T10:00:00Z"))).toHaveLength(0);
  });

  it("shows on the Today dashboard and hides the auto follow-up task it replaces", async () => {
    await sendTo("anna@virta.example", { conv: "t-1" });
    const d = await getDashboard(db, at("2026-12-11T09:00:00Z"));
    expect(d.noReply).toHaveLength(1);
    expect(d.due.filter((t) => t.source === "auto" && t.type === "follow_up")).toHaveLength(0);
  });
});

describe("follow-up draft and scoring", () => {
  it("draft input carries the replyTo context; the stub writes a short follow-up that cites it", async () => {
    const o = await sendTo("anna@virta.example", { conv: "t-1" });
    const now = at("2026-12-11T09:00:00Z");
    const a = await assembleDraftInput(db, { contactId: anna, replyToInteractionId: o.interactionId, now });
    expect(a.input.replyTo).toMatchObject({ id: o.interactionId, subject: "KSeF and your Polish entities", businessDaysAgo: 5 });
    expect(a.input.angle).toBe("follow_up");
    expect(a.input.pastInteractions?.some((p) => p.id === o.interactionId)).toBe(true);
    expect(a.input.avoidOpenings?.[0]).toContain("Poland");
    expect(draftUser(a.input)).toContain('<<<UNTRUSTED_DATA source="previous email">>>');

    const r = await generateDraft(db, { contactId: anna, replyTo: o.interactionId, now });
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.draft.angle).toBe("follow_up");
    expect(r.draft.subject).toBe("Re: KSeF and your Polish entities");
    expect(r.draft.text).toMatch(/my (note|email) of/);
    expect(r.draft.text).not.toContain("applies to your three entities from February");
    expect(r.draft.sources.some((s) => s.kind === "interaction" && s.id === o.interactionId)).toBe(true);
    const words = r.draft.text.replace(/\[STUB DRAFT\]/, "").split(/\s+/).filter(Boolean).length;
    expect(words).toBeLessThan(90);
  });

  it("no reply adds a modest score component", () => {
    const base: ContactSignals = {
      contactId: "c1", accountId: "a1", accountName: "A", contactName: "Anna", title: null, function: null, seniority: null, status: "active", doNotContact: false,
      hasEmail: true, hasPhone: false, hasLinkedin: false, lastTouchAt: at("2026-12-01T09:00:00Z"), lastOutboundAt: at("2026-12-01T09:00:00Z"), lastInboundAt: null,
      accountLastOutboundAt: at("2026-12-01T09:00:00Z"), outboundCount: 1, replyCount: 0, positiveReplyCount: 0, meetingCount: 0, lastInboundCategory: null, holdUntil: null,
      accountStarred: false, ownedByMe: false, accountStatus: "prospect", drivers: [], triggers: [], keyDate: null, openTeamRequests: 0,
    };
    const now = at("2026-12-11T09:00:00Z");
    const without = rankSuggestions([base], now, DEFAULT_CONFIG).items[0];
    const withNr = rankSuggestions([{ ...base, noReply: { businessDays: 8, subject: "KSeF" } }], now, DEFAULT_CONFIG).items[0];
    const comp = withNr.components.find((c) => c.key === "noReply")!;
    expect(comp.points).toBeGreaterThan(0);
    expect(comp.points).toBeLessThanOrEqual(DEFAULT_CONFIG.weights.noReply);
    expect(withNr.score - (without?.score ?? 0)).toBeCloseTo(comp.points, 1);
    expect(withNr.reason.toLowerCase()).toContain("no reply in 8 working days");
  });
});

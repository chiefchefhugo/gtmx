import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createDb, type Db } from "../db/create";
import * as S from "../db/schema";
import { stubM365, stubMailbox } from "../integrations/m365/stub";
import type { MailMessage } from "../integrations/m365/types";
import { findReturnDates } from "../integrations/ai/stub";
import { ingestMessage, normalizeSubject, syncMail } from "./ingest";
import { findSlots, zonedTime } from "./slots";

let db: Db;
let accountId: string;
const ME = "test.user@gtmx.example";
let n = 0;
const msg = (p: Partial<MailMessage> & Pick<MailMessage, "from" | "toRecipients">): MailMessage => ({
  id: `m${++n}`,
  internetMessageId: `<m${n}@test.example>`,
  conversationId: p.conversationId ?? `c${n}`,
  ccRecipients: [],
  sentDateTime: "2026-12-01T09:00:00Z",
  subject: "E-invoicing in Germany",
  uniqueBody: "Hello",
  bodyPreview: "Hello",
  ...p,
});

beforeAll(async () => {
  db = await createDb({ pgliteDir: "memory" });
  const [me] = await db.insert(S.teammates).values({ name: "Test User", email: ME, isMe: true }).returning();
  await db.insert(S.voiceProfiles).values({ teammateId: me.id, defaultFollowUpDays: 4 });
  const [a] = await db.insert(S.accounts).values({ name: "Kallio Oy", nameKey: "kallio", domains: ["kallio.example"] }).returning();
  accountId = a.id;
});

describe("mail sync (stub mailbox)", () => {
  it("logs outbound prospect mail, creates the contact and a follow-up", async () => {
    stubMailbox.sentitems.push(
      msg({ from: { address: ME }, toRecipients: [{ name: "Mikko Virtanen", address: "Mikko.Virtanen@kallio.example" }], conversationId: "t1" }),
      msg({ from: { address: ME }, toRecipients: [{ address: "colleague@gtmx.example" }] }), // internal
      msg({ from: { address: ME }, toRecipients: [{ address: "someone@unknown.example" }] }), // no account
    );
    const [sent] = await syncMail(db, stubM365, new Date("2026-12-01T10:00:00Z"));
    expect(sent).toMatchObject({ folder: "sentitems", fetched: 3, logged: 1, skipped: 2 });
    const [c] = await db.select().from(S.contacts).where(eq(S.contacts.email, "mikko.virtanen@kallio.example"));
    expect(c).toMatchObject({ accountId, fullName: "Mikko Virtanen" });
    const tasks = await db.select().from(S.tasks).where(eq(S.tasks.accountId, accountId));
    expect(tasks).toHaveLength(1);
    expect(tasks[0].dueAt?.toISOString()).toBe("2026-12-05T09:00:00.000Z");
    const [acc] = await db.select().from(S.accounts).where(eq(S.accounts.id, accountId));
    expect(acc.lastTouchAt?.toISOString()).toBe("2026-12-01T09:00:00.000Z");
  });

  it("is idempotent across syncs (delta link) and duplicate ids", async () => {
    const reports = await syncMail(db, stubM365);
    expect(reports.every((r) => r.fetched === 0)).toBe(true);
    const all = await db.select().from(S.interactions);
    expect(all).toHaveLength(1);
  });

  it("a 'not now' reply closes the follow-up and sets a key date", async () => {
    stubMailbox.inbox.push(
      msg({
        from: { name: "Mikko Virtanen", address: "mikko.virtanen@kallio.example" },
        toRecipients: [{ address: ME }],
        conversationId: "t1",
        sentDateTime: "2026-12-02T08:00:00Z",
        uniqueBody: "Thanks, not now. Please get back to me in January after the budget round.",
      }),
    );
    const [, inbox] = await syncMail(db, stubM365, new Date("2026-12-02T09:00:00Z"));
    expect(inbox.logged).toBe(1);
    const [t] = await db.select().from(S.tasks).where(eq(S.tasks.accountId, accountId));
    expect(t.status).toBe("done");
    const [kd] = await db.select().from(S.keyDates).where(eq(S.keyDates.accountId, accountId));
    expect(kd.reason).toMatch(/January/);
    const memory = await db.select().from(S.accountMemory).where(eq(S.accountMemory.accountId, accountId));
    expect(memory).toHaveLength(2);
    const audit = await db.select().from(S.aiAuditLog);
    expect(audit.length).toBeGreaterThanOrEqual(2);
    expect(audit.every((a) => a.stub && a.inputSha256.length === 64)).toBe(true);
  });

  it("unmatched sales replies go to the Review tray", async () => {
    stubMailbox.inbox.push(msg({ from: { address: "anna@elsewhere.example" }, toRecipients: [{ address: ME }], uniqueBody: "Sounds good, interested in a call." }));
    const [, inbox] = await syncMail(db, stubM365);
    expect(inbox.review).toBe(1);
    const review = await db.select().from(S.interactions).where(eq(S.interactions.needsReview, true));
    expect(review[0].accountId).toBeNull();
  });

  it("unsubscribe sets do-not-contact", async () => {
    stubMailbox.inbox.push(msg({ from: { address: "mikko.virtanen@kallio.example" }, toRecipients: [{ address: ME }], uniqueBody: "Please unsubscribe me." }));
    await syncMail(db, stubM365);
    const [c] = await db.select().from(S.contacts).where(eq(S.contacts.email, "mikko.virtanen@kallio.example"));
    expect(c.doNotContact).toBe(true);
  });
});

describe("mark as sent + Outlook sync dedupe", () => {
  it("normalises reply and forward prefixes", () => {
    expect(normalizeSubject("Re: VS: Fw:  Peppol  for Groups")).toBe("peppol for groups");
    expect(normalizeSubject("SV: AW: Fwd: x")).toBe("x");
  });

  it("attaches the message id to the interaction Mark as sent logged instead of inserting a duplicate", async () => {
    const me = { email: ME, tenantDomains: ["gtmx.example"] };
    const [acc] = await db.insert(S.accounts).values({ name: "Satama Oy", nameKey: "satama", domains: ["satama.example"] }).returning();
    const [c] = await db.insert(S.contacts).values({ accountId: acc.id, fullName: "Liisa Satama", email: "liisa@satama.example" }).returning();
    const [logged] = await db
      .insert(S.interactions)
      .values({ accountId: acc.id, channel: "email", direction: "outbound", occurredAt: new Date("2026-12-10T10:00:00Z"), subject: "Peppol for Satama", body: "Hi Liisa", tags: ["gtmx-draft"] })
      .returning();
    await db.insert(S.interactionContacts).values({ interactionId: logged.id, contactId: c.id, role: "to" });

    const out = await ingestMessage(
      db,
      msg({ from: { address: ME }, toRecipients: [{ address: "liisa@satama.example" }], subject: "VS: Peppol for Satama", sentDateTime: "2026-12-10T09:58:00Z", conversationId: "sat1" }),
      me,
    );
    expect(out).toEqual({ status: "attached", interactionId: logged.id, accountId: acc.id });
    const rows = await db.select().from(S.interactions).where(eq(S.interactions.accountId, acc.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].sourceMessageId).toMatch(/@test\.example>$/);
    expect(rows[0].conversationId).toBe("sat1");

    // Already attached: a second sync of the same message is a duplicate, not a new row.
    const again = await ingestMessage(db, { ...msg({ from: { address: ME }, toRecipients: [{ address: "liisa@satama.example" }] }), internetMessageId: rows[0].sourceMessageId! }, me);
    expect(again.status).toBe("duplicate");

    // Same subject but more than 3 days later is a new message.
    const later = await ingestMessage(
      db,
      msg({ from: { address: ME }, toRecipients: [{ address: "liisa@satama.example" }], subject: "Peppol for Satama", sentDateTime: "2026-12-15T09:00:00Z" }),
      me,
    );
    expect(later.status).toBe("logged");
    expect(await db.select().from(S.interactions).where(eq(S.interactions.accountId, acc.id))).toHaveLength(2);
  });
});

describe("return dates", () => {
  it("reads English and Finnish month phrases", () => {
    const now = new Date("2026-12-18T00:00:00Z");
    expect(findReturnDates("come back to me in January", now)).toEqual([{ date: "2027-01-15", phrase: "January" }]);
    expect(findReturnDates("palataan asiaan maaliskuussa", now)[0].date).toBe("2027-03-15");
    expect(findReturnDates("in December 2027", now)[0].date).toBe("2027-12-15");
  });
});

describe("meeting slots", () => {
  it("finds weekday slots in Helsinki hours where everyone is free", () => {
    const from = new Date("2027-01-04T00:00:00Z"); // Monday
    const to = new Date("2027-01-09T00:00:00Z");
    // Both busy all Monday; one busy Tuesday 09:00-10:00 Helsinki.
    const mon = { start: zonedTime(2027, 0, 4, 0, 0, "Europe/Helsinki").toISOString(), end: zonedTime(2027, 0, 5, 0, 0, "Europe/Helsinki").toISOString() };
    const tue = { start: zonedTime(2027, 0, 5, 9, 0, "Europe/Helsinki").toISOString(), end: zonedTime(2027, 0, 5, 10, 0, "Europe/Helsinki").toISOString() };
    const slots = findSlots(
      [
        { email: "a", busy: [mon] },
        { email: "b", busy: [mon, tue] },
      ],
      from,
      to,
      { notBefore: from },
    );
    expect(slots.map((s) => s.start.toISOString())).toEqual(["2027-01-05T08:00:00.000Z", "2027-01-06T07:00:00.000Z", "2027-01-07T07:00:00.000Z"]);
  });

  it("handles daylight saving (Helsinki summer is UTC+3)", () => {
    expect(zonedTime(2027, 6, 1, 9, 0, "Europe/Helsinki").toISOString()).toBe("2027-07-01T06:00:00.000Z");
  });
});

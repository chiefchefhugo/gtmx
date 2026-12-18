import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createDb, type Db } from "../db/create";
import * as S from "../db/schema";
import { HttpError } from "../http";
import { nameKey } from "../lib/normalize";
import { eraseContact, exportContact, needlesFor } from "./contact";

let db: Db;
let accountId: string;
let anna: typeof S.contacts.$inferSelect;
let ben: typeof S.contacts.$inferSelect;
let solo: string;
let shared: string;

beforeAll(async () => {
  db = await createDb({ pgliteDir: "memory" });
  const [a] = await db.insert(S.accounts).values({ name: "Erase Oy", nameKey: nameKey("Erase Oy"), notes: "Contact is Anna Virta (anna.virta@erase.example)." }).returning();
  accountId = a.id;
  [anna] = await db.insert(S.contacts).values({ accountId, fullName: "Anna Virta", firstName: "Anna", lastName: "Virta", email: "anna.virta@erase.example", phone: "+358 40 123 4567" }).returning();
  [ben] = await db.insert(S.contacts).values({ accountId, fullName: "Ben Koski", firstName: "Ben", lastName: "Koski", email: "ben@erase.example" }).returning();
  const [i1] = await db.insert(S.interactions).values({ accountId, channel: "email", direction: "inbound", occurredAt: new Date(), subject: "Re: hello", body: "Hi, Anna Virta here. Reach me at anna.virta@erase.example. Anna", summary: "Anna asked for a call" }).returning();
  const [i2] = await db.insert(S.interactions).values({ accountId, channel: "email", direction: "outbound", occurredAt: new Date(), body: "Hi Anna and Ben, anna.virta@erase.example in copy" }).returning();
  solo = i1.id;
  shared = i2.id;
  await db.insert(S.interactionContacts).values([
    { interactionId: i1.id, contactId: anna.id, role: "from" },
    { interactionId: i2.id, contactId: anna.id, role: "to" },
    { interactionId: i2.id, contactId: ben.id, role: "to" },
  ]);
  await db.insert(S.accountMemory).values([{ accountId, entry: "ANNA VIRTA prefers phone; ben@erase.example is her colleague." }, { accountId, entry: "Unrelated note." }]);
  await db.insert(S.accountFacts).values({ accountId, contactId: anna.id, claim: "Anna moved from Helsinki.", source: "user" });
  await db.insert(S.messageFingerprints).values([
    { interactionId: i1.id, accountId, phrases: ["Hi Anna", "Great to meet"], callToAction: "Call Anna?" },
    { interactionId: i2.id, accountId, phrases: ["Anna Virta mentioned it"], proofPoint: "Cut AP keying 70%" },
  ]);
  const [d] = await db.insert(S.drafts).values({ accountId, contactId: anna.id, text: "Hi Anna, a note for Anna Virta.", subject: "For Anna" }).returning();
  await db.insert(S.draftVersions).values({ draftId: d.id, n: 1, text: "Hi Anna, v1" });
  await db.insert(S.tasks).values({ type: "follow_up", title: "Call Anna Virta", contactId: anna.id, accountId });
  await db.insert(S.keyDates).values({ accountId, contactId: anna.id, date: "2027-01-10", reason: "Anna said January" });
});
afterAll(async () => {
  await db.$close?.();
});

describe("contact privacy", () => {
  it("exports the person's data and logs it", async () => {
    const x = await exportContact(db, anna.id);
    expect(x.contact.email).toBe("anna.virta@erase.example");
    expect(x.interactions).toHaveLength(2);
    expect(x.facts).toHaveLength(1);
    expect(x.drafts).toHaveLength(1);
    expect(x.memoryMentions).toHaveLength(1);
    const log = await db.select().from(S.privacyLog);
    expect(log.map((l) => l.action)).toEqual(["export"]);
  });

  it("refuses without the typed name", async () => {
    await expect(eraseContact(db, anna.id, "yes")).rejects.toBeInstanceOf(HttpError);
    expect((await db.select().from(S.contacts).where(eq(S.contacts.id, anna.id))).length).toBe(1);
  });

  it("does not match inside other words", () => {
    const { direct } = needlesFor({ ...anna, firstName: "Ann" });
    expect("Joanne".replace(direct[direct.length - 1], "X")).toBe("Joanne");
  });

  it("erases the person completely, keeps everyone else", async () => {
    const r = await eraseContact(db, anna.id, " anna virta ");
    expect(r.erased).toBe(true);
    expect(await db.select().from(S.contacts).where(eq(S.contacts.id, anna.id))).toEqual([]);
    expect(await db.select().from(S.contacts).where(eq(S.contacts.id, ben.id))).toHaveLength(1);

    // Contact links gone, interactions (account history) kept.
    expect(await db.select().from(S.interactionContacts).where(eq(S.interactionContacts.contactId, anna.id))).toEqual([]);
    expect(await db.select().from(S.interactionContacts)).toHaveLength(1);
    expect(await db.select().from(S.interactions)).toHaveLength(2);

    // No trace of name, email or phone anywhere in stored text.
    const dump = JSON.stringify({
      i: await db.select().from(S.interactions),
      m: await db.select().from(S.accountMemory),
      f: await db.select().from(S.accountFacts),
      fp: await db.select().from(S.messageFingerprints),
      d: await db.select().from(S.drafts),
      v: await db.select().from(S.draftVersions),
      t: await db.select().from(S.tasks),
      k: await db.select().from(S.keyDates),
      a: await db.select().from(S.accounts),
    });
    expect(dump).not.toMatch(/anna|virta/i);
    expect(dump).not.toContain("358 40");

    // Only that person is gone from text: Ben and unrelated notes survive.
    const memory = (await db.select().from(S.accountMemory)).map((m) => m.entry);
    expect(memory).toContain("Unrelated note.");
    expect(memory.some((m) => m.includes("ben@erase.example"))).toBe(true);
    const sharedRow = (await db.select().from(S.interactions).where(eq(S.interactions.id, shared)))[0];
    expect(sharedRow.body).toContain("Ben");
    expect(sharedRow.body).toContain("[erased]");
    const soloRow = (await db.select().from(S.interactions).where(eq(S.interactions.id, solo)))[0];
    expect(soloRow.summary).toBe("[erased] asked for a call");
    const fps = await db.select().from(S.messageFingerprints);
    expect(fps.flatMap((f) => f.phrases)).toContain("Great to meet");
    expect(fps.some((f) => f.proofPoint === "Cut AP keying 70%")).toBe(true);

    // Audit row: hash only.
    const log = (await db.select().from(S.privacyLog)).find((l) => l.action === "erase")!;
    expect(log.subjectSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(log)).not.toMatch(/anna/i);
    expect(log.details.interactions).toBeGreaterThan(0);
  });

  it("404s for an unknown contact", async () => {
    await expect(eraseContact(db, anna.id, "Anna Virta")).rejects.toMatchObject({ status: 404 });
  });
});

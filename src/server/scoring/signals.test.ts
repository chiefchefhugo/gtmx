import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db } from "../db/create";
import * as S from "../db/schema";
import { nameKey } from "../lib/normalize";
import { getStaleContacts, looksLikeLeft, staleReason } from "../queries/freshness";
import { getWeekly, streakOf } from "../queries/weekly";
import { getDashboard } from "../queries/dashboard";
import { loadFeedback, weeklyGoal } from "./feedback";
import { getSuggestions, recordSuggestionFeedback } from "./signals";

const NOW = new Date("2026-12-18T09:00:00Z");
const DAY = 86_400_000;
let db: Db;
beforeAll(async () => {
  db = await createDb({ pgliteDir: "memory" });
});
afterAll(async () => {
  await db.$close?.();
});

async function account(name: string, country = "PL", extra: Partial<typeof S.accounts.$inferInsert> = {}) {
  const [a] = await db.insert(S.accounts).values({ name, nameKey: nameKey(name), status: "prospect", ...extra }).returning();
  await db.insert(S.accountLocations).values({ accountId: a.id, country, type: "hq" });
  return a;
}
async function person(accountId: string, name: string, extra: Partial<typeof S.contacts.$inferInsert> = {}) {
  const [c] = await db
    .insert(S.contacts)
    .values({ accountId, fullName: name, email: `${nameKey(name).replace(/\s/g, "")}@example.test`, function: "Finance", seniority: "c_level", ...extra })
    .returning();
  return c;
}
async function touch(accountId: string, contactId: string, daysAgo: number, direction: "outbound" | "inbound" = "outbound", category?: string) {
  const [i] = await db
    .insert(S.interactions)
    .values({ accountId, channel: "email", direction, occurredAt: new Date(NOW.getTime() - daysAgo * DAY), category: category ?? null })
    .returning();
  await db.insert(S.interactionContacts).values({ interactionId: i.id, contactId });
  return i;
}

describe("suggestions from the database", () => {
  it("ranks a driver account first, explains it, and respects holds and the min gap", async () => {
    await db.insert(S.drivers).values({ name: "Poland KSeF", category: "regulation", countries: ["PL"], date: "2027-01-01" });
    const hot = await account("Hot Group", "PL", { starred: true });
    const hotC = await person(hot.id, "Hanna Hot");
    const dull = await account("Dull Group", "FI");
    await person(dull.id, "Dan Dull");
    const recent = await account("Recent Group", "PL");
    const recentC = await person(recent.id, "Rita Recent");
    await touch(recent.id, recentC.id, 1);
    const gone = await account("Gone Group", "PL");
    await person(gone.id, "Bo Bounced", { status: "bounced" });

    const items = await getSuggestions(db, NOW, 10);
    expect(items[0].contactId).toBe(hotC.id);
    expect(items[0].reason).toMatch(/^Poland KSeF in \d+ (days|months)/);
    const ids = items.map((i) => i.accountId);
    expect(ids).not.toContain(recent.id); // inside the min gap
    expect(ids).not.toContain(gone.id); // bounced

    // Snooze removes them; the week-long hold is stored.
    await recordSuggestionFeedback(db, hotC.id, "snooze", NOW);
    expect((await getSuggestions(db, NOW, 10)).map((i) => i.contactId)).not.toContain(hotC.id);
    expect((await getSuggestions(db, new Date(NOW.getTime() + 8 * DAY), 10)).map((i) => i.contactId)).toContain(hotC.id);
  });

  it("not relevant holds the person and down-weights similar people", async () => {
    const a = await account("Alpha Tax", "SE");
    const b = await account("Beta Tax", "SE");
    const x = await person(a.id, "Xena Tax", { function: "Tax" });
    const y = await person(b.id, "Yan Tax", { function: "Tax" });
    const before = (await getSuggestions(db, NOW, 50)).find((s) => s.contactId === y.id)!;
    const entry = await recordSuggestionFeedback(db, x.id, "not_relevant", NOW);
    expect(entry?.features).toContain("function:tax");
    const after = await getSuggestions(db, NOW, 50);
    expect(after.map((s) => s.contactId)).not.toContain(x.id);
    expect(after.find((s) => s.contactId === y.id)!.score).toBeLessThan(before.score);
    expect((await loadFeedback(db)).entries.length).toBeGreaterThan(0);
  });

  it("unknown contact feedback returns null; dashboard.suggested carries the new fields", async () => {
    expect(await recordSuggestionFeedback(db, "00000000-0000-4000-8000-000000000000", "snooze")).toBeNull();
    const d = await getDashboard(db, NOW);
    expect(d.suggested[0]).toMatchObject({ channel: expect.any(String), angle: expect.any(String), score: expect.any(Number) });
  });
});

describe("weekly rhythm", () => {
  it("counts touches, replies and meetings this week against the goal", async () => {
    const prev = db;
    db = await createDb({ pgliteDir: "memory" });
    await prev.$close?.();
    const a = await account("Weekly Oy", "FI");
    const c = await person(a.id, "Wen Weekly");
    await touch(a.id, c.id, 0);
    await touch(a.id, c.id, 1, "inbound");
    await touch(a.id, c.id, 20);
    await db.insert(S.opportunities).values({ accountId: a.id, createdAt: NOW });
    await db.insert(S.appSettings).values({ key: "weekly_touch_goal", value: 10 });
    const w = await getWeekly(db, NOW);
    expect(w).toMatchObject({ touches: 1, replies: 1, meetings: 1, goal: 10, weekStart: "2026-12-14" });
    expect(w.streak).toBe(1); // today only
    expect(await weeklyGoal(db)).toBe(10);
  });

  it("streak counts consecutive working days and forgives an unfinished today", () => {
    const days = new Set(["2026-12-17", "2026-12-16", "2026-12-15", "2026-12-14", "2026-12-11", "2026-12-09"]);
    expect(streakOf(days, NOW)).toBe(5); // Fri 18 empty but not over; weekend skipped; Thu 10 missing ends it
  });
});

describe("contact freshness", () => {
  const c = (over = {}) => ({ status: "active" as const, createdAt: new Date("2024-01-01"), lastVerifiedAt: null, lastTouchAt: null, ...over });
  it("flags bounced, left, auto-reply and 18 months of silence", () => {
    expect(staleReason(c({ status: "bounced" }), { leftAutoReply: false, lastInteractionAt: null }, NOW)).toBe("bounced");
    expect(staleReason(c({ status: "left" }), { leftAutoReply: false, lastInteractionAt: null }, NOW)).toBe("left");
    expect(staleReason(c(), { leftAutoReply: true, lastInteractionAt: null }, NOW)).toBe("auto_reply");
    expect(staleReason(c(), { leftAutoReply: false, lastInteractionAt: null }, NOW)).toBe("inactive");
    expect(staleReason(c(), { leftAutoReply: false, lastInteractionAt: new Date(NOW.getTime() - 100 * DAY) }, NOW)).toBeNull();
    expect(staleReason(c({ createdAt: new Date("2026-06-01") }), { leftAutoReply: false, lastInteractionAt: null }, NOW)).toBeNull();
  });

  it("recognises 'no longer with' replies", () => {
    expect(looksLikeLeft("Please note Anna is no longer with Acme Oy.")).toBe(true);
    expect(looksLikeLeft("Back on Monday")).toBe(false);
  });

  it("builds the queue for an account", async () => {
    const a = await account("Stale Oy", "FI");
    const left = await person(a.id, "Lena Left");
    await person(a.id, "Fresh Fran", { createdAt: new Date(NOW.getTime() - 5 * DAY) });
    const [i] = await db
      .insert(S.interactions)
      .values({ accountId: a.id, channel: "email", direction: "inbound", occurredAt: new Date(NOW.getTime() - 3 * DAY), category: "out_of_office", body: "Lena is no longer with the company." })
      .returning();
    await db.insert(S.interactionContacts).values({ interactionId: i.id, contactId: left.id });
    const q = await getStaleContacts(db, { accountId: a.id, now: NOW });
    expect(q.map((x) => [x.name, x.reason])).toEqual([["Lena Left", "auto_reply"]]);
  });
});

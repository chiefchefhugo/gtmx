/** Suggestion feedback, scoring preferences and the weekly goal, all in app_settings (no schema change). */
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/create";
import { appSettings } from "../db/schema";

const FEEDBACK_KEY = "suggestion_feedback";
const SETTINGS_KEY = "suggestion_prefs";
export const GOAL_KEY = "weekly_touch_goal";
const MAX_ENTRIES = 400;
const DAY = 86_400_000;

export const FeedbackEntry = z.object({
  contactId: z.uuid(),
  accountId: z.uuid().nullable(),
  kind: z.enum(["not_relevant", "snooze"]),
  features: z.array(z.string()).max(30).default([]),
  at: z.string(),
  until: z.string().nullable().default(null),
});
export type FeedbackEntry = z.output<typeof FeedbackEntry>;

async function get(db: Db, key: string): Promise<unknown> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, key));
  return row?.value;
}
async function put(db: Db, key: string, value: unknown) {
  await db.insert(appSettings).values({ key, value }).onConflictDoUpdate({ target: appSettings.key, set: { value } });
}

export async function loadFeedback(db: Db): Promise<{ entries: FeedbackEntry[] }> {
  const r = z.array(FeedbackEntry).safeParse(await get(db, FEEDBACK_KEY));
  return { entries: r.success ? r.data : [] };
}

/** Record an answer. "not_relevant" holds the person for 90 days and teaches the score; "snooze" holds for a week. */
export async function recordFeedback(
  db: Db,
  input: { contactId: string; accountId: string | null; kind: "not_relevant" | "snooze"; features?: string[] },
  now = new Date(),
): Promise<FeedbackEntry> {
  const entry: FeedbackEntry = {
    contactId: input.contactId,
    accountId: input.accountId,
    kind: input.kind,
    features: input.kind === "not_relevant" ? (input.features ?? []) : [],
    at: now.toISOString(),
    until: new Date(now.getTime() + (input.kind === "snooze" ? 7 : 90) * DAY).toISOString(),
  };
  const { entries } = await loadFeedback(db);
  await put(db, FEEDBACK_KEY, [...entries, entry].slice(-MAX_ENTRIES));
  return entry;
}

const Prefs = z.object({ minGapBusinessDays: z.number().int().min(1).max(30).default(5) });

export async function loadScoreSettings(db: Db) {
  const r = Prefs.safeParse((await get(db, SETTINGS_KEY)) ?? {});
  return r.success ? r.data : Prefs.parse({});
}

export async function weeklyGoal(db: Db): Promise<number> {
  const v = await get(db, GOAL_KEY);
  return typeof v === "number" && v > 0 && v <= 500 ? Math.round(v) : 25;
}

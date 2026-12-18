/**
 * First-run state, all in app_settings (no schema change):
 *   onboarding.welcome   { at, skipped }          the welcome tour was seen (or skipped) once
 *   onboarding.demo      { startedAt, milestones, dismissed }   demo guide strip and "Try this" progress
 * Nothing here is secret and nothing leaves the database.
 */
import { eq, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import { accounts, appSettings } from "../db/schema";

const WELCOME_KEY = "onboarding.welcome";
const DEMO_KEY = "onboarding.demo";

async function get<T>(db: Db, key: string): Promise<T | null> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, key));
  return (row?.value as T | undefined) ?? null;
}
async function put(db: Db, key: string, value: unknown) {
  await db.insert(appSettings).values({ key, value }).onConflictDoUpdate({ target: appSettings.key, set: { value } });
}

/** Demo workspace flag (the hosted preview seeds invented accounts with GTMX_DEMO=1). */
export const isDemoMode = (env: NodeJS.ProcessEnv = process.env) => env.GTMX_DEMO === "1";

// ---------- welcome ----------
export type WelcomeState = { done: boolean; at: string | null; skipped: boolean };

export async function getWelcome(db: Db): Promise<WelcomeState> {
  const v = await get<{ at?: string; skipped?: boolean }>(db, WELCOME_KEY);
  return v ? { done: true, at: v.at ?? null, skipped: !!v.skipped } : { done: false, at: null, skipped: false };
}

export async function completeWelcome(db: Db, skipped: boolean, now = new Date()): Promise<WelcomeState> {
  await put(db, WELCOME_KEY, { at: now.toISOString(), skipped });
  return { done: true, at: now.toISOString(), skipped };
}

export async function resetWelcome(db: Db): Promise<void> {
  await db.delete(appSettings).where(eq(appSettings.key, WELCOME_KEY));
}

/**
 * Whether Today should send the owner to /welcome. Only for a real sign-in (auth on): with sign-in off
 * (local development, tests) nobody "signs in for the first time", so nothing redirects.
 */
export async function shouldShowWelcome(db: Db, authOn: boolean): Promise<boolean> {
  return authOn && !(await getWelcome(db)).done;
}

// ---------- demo guide ----------
export const MILESTONES = ["next_move", "precall_brief", "palette", "brief_export"] as const;
export type Milestone = (typeof MILESTONES)[number];

export type DemoState = { startedAt: string; milestones: Partial<Record<Milestone, string>>; dismissed: boolean };

export async function getDemoState(db: Db, now = new Date()): Promise<DemoState> {
  const v = await get<Partial<DemoState>>(db, DEMO_KEY);
  if (v?.startedAt) return { startedAt: v.startedAt, milestones: v.milestones ?? {}, dismissed: !!v.dismissed };
  const fresh: DemoState = { startedAt: now.toISOString(), milestones: {}, dismissed: false };
  await put(db, DEMO_KEY, fresh);
  return fresh;
}

/** Records the first time a UI-only step happened. Later calls change nothing. */
export async function recordMilestone(db: Db, key: Milestone, now = new Date()): Promise<void> {
  const s = await getDemoState(db, now);
  if (s.milestones[key]) return;
  await put(db, DEMO_KEY, { ...s, milestones: { ...s.milestones, [key]: now.toISOString() } });
}

export async function setDemoDismissed(db: Db, dismissed: boolean): Promise<void> {
  const s = await getDemoState(db);
  await put(db, DEMO_KEY, { ...s, dismissed });
}

/** Start the guide over: new start time, no milestones. Rows created before it no longer count. */
export async function restartDemoGuide(db: Db, now = new Date()): Promise<void> {
  await put(db, DEMO_KEY, { startedAt: now.toISOString(), milestones: {}, dismissed: false });
}

/** What the shell needs to draw the demo strip (null when this is not a demo workspace). */
export async function demoShell(db: Db): Promise<{ dismissed: boolean; accounts: number } | null> {
  if (!isDemoMode()) return null;
  const [s, [{ n }]] = await Promise.all([getDemoState(db), db.select({ n: sql<number>`count(*)::int` }).from(accounts)]);
  return { dismissed: s.dismissed, accounts: n };
}

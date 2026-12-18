import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseJson, route } from "@/server/http";
import { requireSession } from "@/server/auth/request";
import { loadChecklist } from "@/server/onboarding/checklist";
import { GoalSchema, setWeeklyGoal } from "@/server/onboarding/goal";
import {
  completeWelcome,
  getDemoState,
  getWelcome,
  isDemoMode,
  MILESTONES,
  recordMilestone,
  resetWelcome,
  restartDemoGuide,
  setDemoDismissed,
} from "@/server/onboarding/state";

export const dynamic = "force-dynamic";

/** Welcome flag, demo-guide state and the derived "Try this" checklist. */
export const GET = route(async () => {
  await requireSession();
  const db = await getDb();
  const demo = isDemoMode();
  return json({
    welcome: await getWelcome(db),
    demo: demo ? { enabled: true, dismissed: (await getDemoState(db)).dismissed, checklist: await loadChecklist(db) } : { enabled: false },
  });
});

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("welcome_done"), skipped: z.boolean().default(false) }),
  z.object({ action: z.literal("welcome_reset") }),
  z.object({ action: z.literal("goal"), goal: GoalSchema }),
  z.object({ action: z.literal("demo_dismiss") }),
  z.object({ action: z.literal("demo_restore") }),
  z.object({ action: z.literal("demo_restart") }),
  z.object({ action: z.literal("event"), key: z.enum(MILESTONES) }),
]);

export const POST = route(async (req) => {
  await requireSession();
  const b = await parseJson(req, Body);
  const db = await getDb();
  switch (b.action) {
    case "welcome_done":
      return json({ welcome: await completeWelcome(db, b.skipped) });
    case "welcome_reset":
      await resetWelcome(db);
      return json({ welcome: await getWelcome(db) });
    case "goal":
      return json({ goal: await setWeeklyGoal(db, b.goal) });
    case "demo_dismiss":
      await setDemoDismissed(db, true);
      return json({ ok: true });
    case "demo_restore":
      await setDemoDismissed(db, false);
      return json({ ok: true });
    case "demo_restart":
      await restartDemoGuide(db);
      return json({ ok: true });
    case "event":
      if (isDemoMode()) await recordMilestone(db, b.key);
      return json({ ok: true });
  }
});

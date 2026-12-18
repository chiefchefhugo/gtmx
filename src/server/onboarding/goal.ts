import { z } from "zod";
import type { Db } from "../db/create";
import { appSettings } from "../db/schema";
import { GOAL_KEY } from "../scoring/feedback";

export const GoalSchema = z.number().int().min(1).max(500);

/** Weekly touch goal, stored where Today's week strip already reads it. */
export async function setWeeklyGoal(db: Db, goal: number): Promise<number> {
  const value = GoalSchema.parse(Math.round(goal));
  await db.insert(appSettings).values({ key: GOAL_KEY, value }).onConflictDoUpdate({ target: appSettings.key, set: { value } });
  return value;
}

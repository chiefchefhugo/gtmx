import "server-only";
import { cache } from "react";
import { toTodayView } from "@/components/dashboard/view";
import { getDb } from "@/server/db/client";
import { getDashboard } from "@/server/queries/dashboard";
import { getSenderSettings } from "@/server/drafting/sender";
import { getWeekly } from "@/server/queries/weekly";

/** One dashboard query per request, shared by the shell (badges) and the Today page. */
export const loadToday = cache(async () => {
  const db = await getDb();
  const [dash, sender, weekly] = await Promise.all([getDashboard(db), getSenderSettings(db), getWeekly(db)]);
  return { ...toTodayView(dash, new Date(), sender.firstName), weekly };
});

/**
 * review: the shell's badges (Due, Team) on every screen. Same counts as Today, without scoring every contact
 * for suggestions, which made each navigation pay the full Today cost (about 0.5 s at 3,000 accounts).
 */
export const loadShellBadges = cache(async () => {
  const db = await getDb();
  const [dash, sender] = await Promise.all([getDashboard(db, new Date(), { suggestions: false }), getSenderSettings(db)]);
  return { stats: toTodayView(dash, new Date(), sender.firstName).stats };
});

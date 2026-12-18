import "server-only";
import { cache } from "react";
import { toTodayView } from "@/components/dashboard/view";
import { getDb } from "@/server/db/client";
import { getDashboard } from "@/server/queries/dashboard";
import { getSenderSettings } from "@/server/drafting/sender";

/** One dashboard query per request, shared by the shell (badges) and the Today page. */
export const loadToday = cache(async () => {
  const db = await getDb();
  const [dash, sender] = await Promise.all([getDashboard(db), getSenderSettings(db)]);
  return toTodayView(dash, new Date(), sender.firstName);
});

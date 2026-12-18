import "server-only";
import { cache } from "react";
import { toTodayView } from "@/components/dashboard/view";
import { getDb } from "@/server/db/client";
import { getDashboard } from "@/server/queries/dashboard";

/** One dashboard query per request, shared by the shell (badges) and the Today page. */
export const loadToday = cache(async () => {
  const db = await getDb();
  return toTodayView(await getDashboard(db));
});

import type { Metadata } from "next";
import { Welcome } from "@/components/onboarding/welcome";
import { getDb } from "@/server/db/client";
import { getProfile } from "@/server/auth/profile";
import { presetStatus } from "@/server/drivers/store";
import { weeklyGoal } from "@/server/scoring/feedback";

export const metadata: Metadata = { title: "Welcome" };
export const dynamic = "force-dynamic";

/** First-run welcome: four calm steps, shown once after the first sign-in and replayable from Settings. */
export default async function WelcomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const db = await getDb();
  const [profile, presets, goal] = await Promise.all([getProfile(db), presetStatus(db), weeklyGoal(db)]);
  return <Welcome profile={profile} goal={goal} presets={presets} replay={sp.replay === "1"} />;
}

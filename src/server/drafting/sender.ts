/**
 * The seller's own settings as the drafts studio sees them. The profile saved in
 * Settings (app_settings "profile") wins; the voice profile and the "me" teammate
 * are the fallback for anything the owner has not set there.
 */
import { eq } from "drizzle-orm";
import { getSavedProfile } from "../auth/profile";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import type { DraftLanguage } from "./constants";

export type SenderSettings = {
  /** Full name, empty when unknown. */
  name: string;
  /** First name for the sign-off, or undefined. */
  firstName: string | undefined;
  language: DraftLanguage;
  timeZone: string;
  /** Default follow-up offset for "Mark as sent". */
  followUpDays: number;
  /** onboarding stream: what the seller sells, in one line (Settings profile). Empty when not set. */
  sells: string;
};

export const DEFAULT_FOLLOW_UP_DAYS = 7;

export async function getSenderSettings(db: Db): Promise<SenderSettings> {
  const [saved, [voice], [me]] = await Promise.all([
    getSavedProfile(db),
    db.select().from(S.voiceProfiles).limit(1),
    db.select({ name: S.teammates.name }).from(S.teammates).where(eq(S.teammates.isMe, true)).limit(1),
  ]);
  const name = saved?.name?.trim() || me?.name?.trim() || "";
  const language: DraftLanguage = (saved?.defaultLanguage ?? voice?.defaultLanguage) === "fi" ? "fi" : "en";
  const timeZone = saved?.timeZone || voice?.timezone || "Europe/London";
  const days = voice?.defaultFollowUpDays;
  return {
    name,
    firstName: name ? name.split(/\s+/)[0] : undefined,
    language,
    timeZone,
    sells: saved?.sells?.trim() ?? "",
    followUpDays: typeof days === "number" && days > 0 && days <= 90 ? days : DEFAULT_FOLLOW_UP_DAYS,
  };
}

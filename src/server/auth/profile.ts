/** Owner profile and preferences, stored in app_settings under "profile". */
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/create";
import { appSettings } from "../db/schema";

export const isTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

export const ProfileSchema = z.object({
  name: z.string().trim().max(120).default(""),
  emailSignature: z.string().max(2000).default(""),
  defaultLanguage: z.enum(["en", "fi"]).default("en"),
  timeZone: z.string().trim().max(64).refine(isTimeZone, "Unknown time zone").default("Europe/London"),
  /** onboarding stream: "what I sell" in one line. Omitted on save = keep what is stored. */
  sells: z.string().trim().max(240).optional(),
});
export type Profile = z.output<typeof ProfileSchema>;

const KEY = "profile";

export async function getProfile(db: Db): Promise<Profile> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, KEY));
  const r = ProfileSchema.safeParse(row?.value ?? {});
  return r.success ? r.data : ProfileSchema.parse({});
}

/** The saved profile, or null when the owner never saved one (callers then fall back to voice_profiles). */
export async function getSavedProfile(db: Db): Promise<Profile | null> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, KEY));
  if (!row) return null;
  const r = ProfileSchema.safeParse(row.value ?? {});
  return r.success ? r.data : null;
}

export async function saveProfile(db: Db, p: Profile): Promise<Profile> {
  const value = ProfileSchema.parse(p);
  if (value.sells === undefined) {
    const prev = await getSavedProfile(db);
    if (prev?.sells) value.sells = prev.sells;
  }
  await db.insert(appSettings).values({ key: KEY, value }).onConflictDoUpdate({ target: appSettings.key, set: { value } });
  return value;
}

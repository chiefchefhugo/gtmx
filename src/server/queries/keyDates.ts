import { eq } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";

/** Mark a key date done/dismissed, or move it (snooze = new date, status stays open). */
export async function updateKeyDate(db: Db, id: string, patch: { status?: "open" | "done" | "dismissed"; date?: string }) {
  const [row] = await db.update(S.keyDates).set(patch).where(eq(S.keyDates.id, id)).returning();
  return row ?? null;
}

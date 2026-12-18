"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/server/db/client";
// review: Server Functions are reachable by a direct POST to any page (public ones too), so each one checks the session.
import { requireSession } from "@/server/auth/request";
import { updateKeyDate } from "@/server/queries/keyDates";
import { updateTask } from "@/server/queries/tasks";
import { eq } from "drizzle-orm";
import { keyDates } from "@/server/db/schema";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Today item ids are "t-<task uuid>" or "kd-<key date uuid>" (see toTodayView). */
function parse(itemId: string): { kind: "t" | "kd"; id: string } {
  const [kind, ...rest] = itemId.split("-");
  const id = rest.join("-");
  if ((kind !== "t" && kind !== "kd") || !UUID.test(id)) throw new Error("Unknown item");
  return { kind, id };
}

/** quality stream: what Undo needs to put a Today item back (items on Today are always open). */
export type DueUndo = { itemId: string; date?: string };

export async function markDone(itemId: string): Promise<{ ok: boolean; undo?: DueUndo }> {
  await requireSession();
  const { kind, id } = parse(itemId);
  const db = await getDb();
  const row = kind === "t" ? await updateTask(db, id, { status: "done" }) : await updateKeyDate(db, id, { status: "done" });
  revalidatePath("/", "layout");
  return { ok: !!row, undo: row ? { itemId } : undefined };
}

export async function snooze(itemId: string, days: number): Promise<{ ok: boolean; undo?: DueUndo }> {
  await requireSession();
  const { kind, id } = parse(itemId);
  const d = Math.min(Math.max(Math.round(days), 1), 365);
  const until = new Date(Date.now() + d * 86_400_000);
  const db = await getDb();
  let undo: DueUndo | undefined;
  let row;
  if (kind === "t") {
    row = await updateTask(db, id, { status: "snoozed", snoozedUntil: until });
    if (row) undo = { itemId };
  } else {
    const [prev] = await db.select({ date: keyDates.date }).from(keyDates).where(eq(keyDates.id, id));
    row = await updateKeyDate(db, id, { date: until.toISOString().slice(0, 10) });
    if (row && prev) undo = { itemId, date: prev.date };
  }
  revalidatePath("/", "layout");
  return { ok: !!row, undo };
}

/** quality stream: Undo for done / snooze. Reopens the item and, for a snoozed key date, restores its date. */
export async function undoDue(u: DueUndo): Promise<{ ok: boolean }> {
  await requireSession();
  const { kind, id } = parse(u.itemId);
  if (u.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(u.date)) throw new Error("Bad date");
  const db = await getDb();
  const row =
    kind === "t" ? await updateTask(db, id, { status: "open" }) : await updateKeyDate(db, id, { status: "open", ...(u.date ? { date: u.date } : {}) });
  revalidatePath("/", "layout");
  return { ok: !!row };
}

"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/server/db/client";
import { updateKeyDate } from "@/server/queries/keyDates";
import { updateTask } from "@/server/queries/tasks";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Today item ids are "t-<task uuid>" or "kd-<key date uuid>" (see toTodayView). */
function parse(itemId: string): { kind: "t" | "kd"; id: string } {
  const [kind, ...rest] = itemId.split("-");
  const id = rest.join("-");
  if ((kind !== "t" && kind !== "kd") || !UUID.test(id)) throw new Error("Unknown item");
  return { kind, id };
}

export async function markDone(itemId: string): Promise<{ ok: boolean }> {
  const { kind, id } = parse(itemId);
  const db = await getDb();
  const row = kind === "t" ? await updateTask(db, id, { status: "done" }) : await updateKeyDate(db, id, { status: "done" });
  revalidatePath("/", "layout");
  return { ok: !!row };
}

export async function snooze(itemId: string, days: number): Promise<{ ok: boolean }> {
  const { kind, id } = parse(itemId);
  const d = Math.min(Math.max(Math.round(days), 1), 365);
  const until = new Date(Date.now() + d * 86_400_000);
  const db = await getDb();
  const row =
    kind === "t"
      ? await updateTask(db, id, { status: "snoozed", snoozedUntil: until })
      : await updateKeyDate(db, id, { date: until.toISOString().slice(0, 10) });
  revalidatePath("/", "layout");
  return { ok: !!row };
}

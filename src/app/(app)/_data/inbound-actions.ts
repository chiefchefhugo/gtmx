"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/server/db/client";
// review: Server Functions are reachable by a direct POST to any page (public ones too), so each one checks the session.
import { requireSession } from "@/server/auth/request";
import { resumeNoReply, snoozeNoReply, stopNoReply } from "@/server/followups/noreply";
import { resolveReview } from "@/server/mail/review";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const checkKey = (k: string) => {
  if (typeof k !== "string" || k.length < 3 || k.length > 400) throw new Error("Unknown thread");
};

/** stream: inbound. No reply: snooze a thread for 3 days. */
export async function snoozeNoReplyAction(threadKey: string, interactionId: string): Promise<{ ok: boolean }> {
  await requireSession();
  checkKey(threadKey);
  if (!UUID.test(interactionId)) throw new Error("Unknown item");
  await snoozeNoReply(await getDb(), threadKey, interactionId, 3);
  revalidatePath("/", "layout");
  return { ok: true };
}

/** stream: inbound. No reply: stop reminding for this thread. */
export async function stopNoReplyAction(threadKey: string, interactionId: string): Promise<{ ok: boolean }> {
  await requireSession();
  checkKey(threadKey);
  if (!UUID.test(interactionId)) throw new Error("Unknown item");
  await stopNoReply(await getDb(), threadKey, interactionId);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function undoNoReplyAction(threadKey: string): Promise<{ ok: boolean }> {
  await requireSession();
  checkKey(threadKey);
  await resumeNoReply(await getDb(), threadKey);
  revalidatePath("/", "layout");
  return { ok: true };
}

const FIELDS = new Set(["memory", "key_date", "follow_up", "do_not_contact", "contact_email", "contact_phone", "payment"]);

/** stream: inbound. Review tray: confirm the listed changes (others are rejected), or delete the message. */
export async function resolveReviewAction(interactionId: string, decision: { accept?: string[]; dismiss?: boolean }): Promise<{ ok: boolean }> {
  await requireSession();
  if (!UUID.test(interactionId)) throw new Error("Unknown item");
  const accept = (decision.accept ?? []).filter((f) => FIELDS.has(f)) as Parameters<typeof resolveReview>[1]["accept"];
  await resolveReview(await getDb(), { interactionId, accept, dismiss: decision.dismiss });
  revalidatePath("/", "layout");
  return { ok: true };
}

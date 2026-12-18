/**
 * The run sheet's state machine, pure. A row moves queued -> drafted (the draft is written
 * the moment the row is opened, never ahead) -> sent, or to skipped and back. A paused
 * campaign writes nothing new; a done one changes nothing.
 */
import type { CampaignStatus, ItemState, Progress } from "./constants";

export type QueueEvent = "open" | "rewrite" | "sent" | "skip" | "restore";

export type Transition = { ok: true; state: ItemState; generate: boolean } | { ok: false; status: number; error: string };

const no = (status: number, error: string): Transition => ({ ok: false, status, error });
const go = (state: ItemState, generate = false): Transition => ({ ok: true, state, generate });

export function transition(state: ItemState, event: QueueEvent, ctx: { campaign: CampaignStatus; hasDraft: boolean; included: boolean }): Transition {
  if (!ctx.included) return no(409, "This account is not in the campaign. Include it first.");
  if (ctx.campaign === "done") return event === "open" && (state !== "queued" || ctx.hasDraft) ? go(state) : no(409, "This campaign is done. Resume it to carry on.");
  const paused = ctx.campaign === "paused";
  switch (event) {
    case "open":
      if (state === "queued") return paused ? no(409, "Paused. Resume the campaign to write the next draft.") : go("drafted", true);
      if (state === "drafted") return ctx.hasDraft ? go("drafted") : paused ? no(409, "Paused. Resume the campaign to write the next draft.") : go("drafted", true);
      return go(state);
    case "rewrite":
      if (state !== "drafted") return no(409, state === "sent" ? "Already sent." : "Open it first.");
      if (paused) return no(409, "Paused. Resume the campaign to rewrite.");
      return go("drafted", true);
    case "sent":
      // You may already have sent it from Outlook, so a pause does not block logging it.
      if (state === "sent") return no(409, "Already marked as sent.");
      if (state !== "drafted" || !ctx.hasDraft) return no(409, "Open it first, so there is a message to log.");
      return go("sent");
    case "skip":
      if (state === "queued" || state === "drafted") return go("skipped");
      return no(409, state === "sent" ? "Already sent." : "Already skipped.");
    case "restore":
      if (state !== "skipped") return no(409, "Only a skipped row can come back.");
      return go(ctx.hasDraft ? "drafted" : "queued");
  }
}

type Row = { id: string; position: number; state: ItemState; included: boolean };

/** Included rows in queue order. */
export const queueOf = <T extends Row>(rows: T[]) => rows.filter((r) => r.included).sort((a, b) => a.position - b.position);

/** J/K: the next or previous included row, staying put at the ends. */
export function step<T extends Row>(rows: T[], currentId: string | null, dir: 1 | -1): T | null {
  const q = queueOf(rows);
  if (q.length === 0) return null;
  const i = q.findIndex((r) => r.id === currentId);
  if (i < 0) return q[0];
  return q[Math.min(q.length - 1, Math.max(0, i + dir))];
}

/** After S or X: the next row still to do (queued or drafted), wrapping to the top; null when everything is done. */
export function nextPending<T extends Row>(rows: T[], currentId: string | null): T | null {
  const q = queueOf(rows);
  const i = q.findIndex((r) => r.id === currentId);
  const pending = (r: Row) => r.state === "queued" || r.state === "drafted";
  for (let k = 1; k <= q.length; k++) {
    const r = q[(Math.max(0, i) + k) % q.length];
    if (r && r.id !== currentId && pending(r)) return r;
  }
  return null;
}

export function progressOf(rows: Row[], replies = 0, meetings = 0): Progress {
  const q = queueOf(rows);
  const n = (s: ItemState) => q.filter((r) => r.state === s).length;
  return { total: q.length, sent: n("sent"), skipped: n("skipped"), drafted: n("drafted"), queued: n("queued"), replies, meetings };
}

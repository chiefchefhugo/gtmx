/**
 * "Try this": six guided actions for the demo workspace. Each ticks from real data:
 *  - a draft with at least two written versions  -> draft_versions rows created since the guide started
 *  - a call logged                                -> interactions (channel call) created since then
 *  - the rest are screen actions with no row of their own; the app records the first time in
 *    app_settings (see state.ts), so the ticks survive a new device and a cleared browser.
 */
import { and, eq, gt, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { getDemoState, type Milestone } from "./state";

export type ChecklistItem = { id: string; title: string; hint: string; href: string; done: boolean; at: string | null };
export type Checklist = { items: ChecklistItem[]; done: number; total: number; startedAt: string };

export type ChecklistFacts = {
  milestones: Partial<Record<Milestone, string>>;
  /** Earliest time a draft created since the start has two or more written versions, else null. */
  regeneratedAt: string | null;
  /** First call logged since the start, else null. */
  callLoggedAt: string | null;
};

/** Pure: facts in, six items out. */
export function buildChecklist(f: ChecklistFacts, startedAt: string): Checklist {
  const at = (v: string | null | undefined) => v ?? null;
  const items: ChecklistItem[] = [
    { id: "next_move", title: "Open the next best move", hint: "On Today, pick a name in the black panel and press Draft.", href: "/", at: at(f.milestones.next_move) },
    { id: "draft_regenerate", title: "Write a draft and regenerate it", hint: "Open a draft, then press Regenerate. Both versions are kept.", href: "/drafts/new", at: at(f.regeneratedAt) },
    { id: "call_logged", title: "Log a call by voice", hint: "Tap the microphone, say what happened, then save.", href: "/", at: at(f.callLoggedAt) },
    { id: "precall_brief", title: "Open a pre-call brief", hint: "Under Meetings on Today, open the brief before you dial.", href: "/#meetings", at: at(f.milestones.precall_brief) },
    { id: "palette", title: "Search with ⌘K", hint: "Press Command K, or tap the magnifier on your phone, and type a company.", href: "/", at: at(f.milestones.palette) },
    { id: "brief_export", title: "Export a brief", hint: "On Briefs, open a person and press Export PDF or Copy as email.", href: "/briefs", at: at(f.milestones.brief_export) },
  ].map((i) => ({ ...i, done: !!i.at }));
  return { items, done: items.filter((i) => i.done).length, total: items.length, startedAt };
}

export async function loadChecklist(db: Db, now = new Date()): Promise<Checklist> {
  const state = await getDemoState(db, now);
  const since = new Date(state.startedAt);
  const versions = await db
    .select({ draftId: S.draftVersions.draftId, at: S.draftVersions.createdAt })
    .from(S.draftVersions)
    .innerJoin(S.drafts, eq(S.drafts.id, S.draftVersions.draftId))
    .where(and(gt(S.drafts.createdAt, since), eq(S.draftVersions.kind, "generated")))
    .orderBy(S.draftVersions.draftId, S.draftVersions.n);
  const seen = new Map<string, number>();
  let regeneratedAt: Date | null = null;
  for (const v of versions) {
    const n = (seen.get(v.draftId) ?? 0) + 1;
    seen.set(v.draftId, n);
    if (n === 2 && (!regeneratedAt || v.at < regeneratedAt)) regeneratedAt = v.at;
  }
  const [call] = await db
    .select({ at: sql<string | null>`min(${S.interactions.createdAt})` })
    .from(S.interactions)
    .where(and(eq(S.interactions.channel, "call"), gt(S.interactions.createdAt, since)));
  const iso = (v: string | Date | null | undefined) => (v ? new Date(v).toISOString() : null);
  return buildChecklist({ milestones: state.milestones, regeneratedAt: iso(regeneratedAt), callLoggedAt: iso(call?.at) }, state.startedAt);
}

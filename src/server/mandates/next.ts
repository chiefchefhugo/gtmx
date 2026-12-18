import { MANDATES, type CountryMandate, type MandatePhase } from "./data";

export type StripRow = {
  code: string;
  name: string;
  accounts: number;
  phase: MandatePhase;
  /** Whole days from today to the phase date. */
  daysAway: number;
  note?: string;
  lastChecked: string;
};

const DAY = 86_400_000;
const utcDay = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);

/** Earliest phase starting today or later, or null when every phase is already in force. */
export function nextPhase(m: CountryMandate, today: string | Date = new Date()): MandatePhase | null {
  const t = typeof today === "string" ? utcDay(today) : utcDay(today.toISOString());
  const future = m.phases.filter((p) => utcDay(p.date) >= t).sort((a, b) => a.date.localeCompare(b.date));
  return future[0] ?? null;
}

/**
 * Countries where you have accounts and a phase is still ahead, sorted by that date
 * (ties: more accounts first).
 */
export function buildStrip(counts: Record<string, number>, today: string | Date = new Date(), table: CountryMandate[] = MANDATES): StripRow[] {
  const t = typeof today === "string" ? utcDay(today) : utcDay(today.toISOString());
  const rows: StripRow[] = [];
  for (const m of table) {
    const accounts = counts[m.code] ?? 0;
    if (accounts <= 0) continue;
    const phase = nextPhase(m, today);
    if (!phase) continue;
    rows.push({ code: m.code, name: m.name, accounts, phase, daysAway: Math.round((utcDay(phase.date) - t) / DAY), note: m.note, lastChecked: m.lastChecked });
  }
  return rows.sort((a, b) => a.phase.date.localeCompare(b.phase.date) || b.accounts - a.accounts || a.name.localeCompare(b.name));
}

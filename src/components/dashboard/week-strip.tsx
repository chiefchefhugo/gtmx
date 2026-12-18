import type { Weekly } from "./types";

/** This week: a quiet row of four numbers and one hairline of progress. No badges, no confetti. */
export function WeekStrip({ week }: { week: Weekly }) {
  const pct = Math.min(100, Math.round((week.touches / Math.max(1, week.goal)) * 100));
  const items: [string, string][] = [
    ["Meetings booked", String(week.meetings)],
    ["Replies", String(week.replies)],
    ["Streak", week.streak === 1 ? "1 day" : `${week.streak} days`],
  ];
  return (
    <section aria-label="This week" className="grid grid-cols-2 items-end gap-x-8 gap-y-5 border-y border-rule py-5 sm:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
      <div className="col-span-2 flex flex-col gap-2.5 sm:col-span-1">
        <span className="micro flex justify-between">
          <span>This week</span>
          <span>Goal {week.goal}</span>
        </span>
        <span className="flex items-baseline gap-2">
          <span className="font-display text-[2rem] leading-none font-semibold tracking-[-0.03em] tabular">{week.touches}</span>
          <span className="text-small text-ink-3">touches of {week.goal}</span>
        </span>
        <span role="progressbar" aria-label="Touches this week" aria-valuemin={0} aria-valuemax={week.goal} aria-valuenow={Math.min(week.touches, week.goal)} className="block h-px w-full bg-rule">
          <span className="block h-[3px] -translate-y-px bg-ink" style={{ width: `${pct}%` }} />
        </span>
      </div>
      {items.map(([label, value]) => (
        <div key={label} className="flex flex-col gap-1.5">
          <span className="micro">{label}</span>
          <span className="font-display text-[1.375rem] leading-none font-semibold tracking-[-0.02em] tabular">{value}</span>
        </div>
      ))}
    </section>
  );
}

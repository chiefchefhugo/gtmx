import Link from "next/link";

export type TallyRow = { key: string; value: number; label: string; href: string; late?: number };

/** Today at a glance: one number per line, no sentences. "6 Meetings", "4 Calls", "8 Follow-ups · 3 late". */
export function Tally({ rows }: { rows: TallyRow[] }) {
  return (
    <ul aria-label="Today at a glance" className="flex w-full flex-col border-t border-ink sm:max-w-xs">
      {rows.map((r) => (
        <li key={r.key}>
          <Link
            href={r.href}
            className={`row-mark grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-baseline gap-3 border-b border-rule px-1 py-2 ${r.value === 0 ? "text-ink-3" : ""}`}
          >
            <span className="font-display text-[1.75rem] leading-none font-semibold tracking-[-0.03em] tabular">{r.value}</span>
            <span className="font-semibold">{r.label}</span>
            {r.late ? <span className="text-small font-semibold text-signal tabular">{r.late} late</span> : <span />}
          </Link>
        </li>
      ))}
    </ul>
  );
}

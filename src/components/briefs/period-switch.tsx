import Link from "next/link";

const OPTIONS = [
  { key: "2w", label: "Last 2 weeks" },
  { key: "month", label: "Last month" },
  { key: "custom", label: "Custom" },
];

/** Period picker: two presets as links, custom as a plain GET form. No client JS. */
export function PeriodSwitch({ base, kind, from, to }: { base: string; kind: string; from?: string; to?: string }) {
  return (
    <div className="flex flex-col gap-3 print:hidden">
      <div role="group" aria-label="Period" className="flex flex-wrap gap-x-6 gap-y-1">
        {OPTIONS.map((o) => {
          const active = o.key === kind;
          const href = o.key === "custom" ? `${base}?period=custom${from ? `&from=${from}` : ""}${to ? `&to=${to}` : ""}` : `${base}?period=${o.key}`;
          return (
            <Link
              key={o.key}
              href={href}
              aria-current={active ? "true" : undefined}
              className={`inline-flex h-11 items-center border-b-2 text-body transition-colors duration-(--duration-quick) ${
                active ? "border-ink font-semibold text-ink" : "border-transparent text-ink-2 hover:text-ink"
              }`}
            >
              {o.label}
            </Link>
          );
        })}
      </div>
      {kind === "custom" && (
        <form method="get" action={base} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="period" value="custom" />
          <label className="flex flex-col gap-1">
            <span className="micro">From</span>
            <input type="date" name="from" defaultValue={from} required className="h-11 border border-line bg-paper px-3 text-body" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="micro">To</span>
            <input type="date" name="to" defaultValue={to} className="h-11 border border-line bg-paper px-3 text-body" />
          </label>
          <button type="submit" className="inline-flex h-11 items-center border border-ink px-4 font-semibold hover:bg-ink hover:text-paper">
            Apply
          </button>
        </form>
      )}
    </div>
  );
}

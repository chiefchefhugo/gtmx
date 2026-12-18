import type { PipelineStage } from "./types";

const fills = ["bg-ink", "bg-bar-2", "bg-bar-3", "bg-bar-4", "bg-ink"];
const short: Record<string, string> = { opportunity: "Opp." };

/** Slim strip of deals by stage. Width = share of deals. */
export function PipelineStrip({ stages }: { stages: PipelineStage[] }) {
  return (
    <span className="flex flex-col gap-2.5">
      <span className="flex h-2 gap-0.5" aria-hidden>
        {stages.map((s, i) => (
          <span
            key={s.key}
            className={`${fills[i] ?? "bg-bar-4"} origin-left animate-[gtmx-grow_var(--duration-slow)_var(--ease-out)_both]`}
            style={{ flex: Math.max(s.count, 0.25) }}
          />
        ))}
      </span>
      <span className="grid grid-cols-5 text-small text-ink-2">
        {stages.map((s, i) => (
          <span key={s.key} className={i === stages.length - 1 ? "font-semibold text-ink" : ""}>
            {short[s.key] ?? s.label} <span className="tabular">{s.count}</span>
          </span>
        ))}
      </span>
    </span>
  );
}

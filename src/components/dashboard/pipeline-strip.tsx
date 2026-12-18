import type { PipelineStage } from "@/lib/mock/dashboard";
import { Hint } from "../ui/hint";

const fills = ["bg-ink", "bg-bar-2", "bg-bar-3", "bg-bar-4", "bg-signal"];

/** Slim strip of open deals by stage. Width = share of deals. Hover a stage for what it means. */
export function PipelineStrip({ stages }: { stages: PipelineStage[] }) {
  return (
    <div className="flex flex-col gap-3.5 pt-3.5">
      <div className="flex h-2.5 gap-0.5" aria-hidden>
        {stages.map((s, i) => (
          <div key={s.key} className={`${fills[i] ?? "bg-bar-4"} origin-left animate-[gtmx-grow_var(--duration-slow)_var(--ease-out)_both]`} style={{ flex: Math.max(s.count, 0.25) }} />
        ))}
      </div>
      <dl className="grid grid-cols-5 gap-1 text-small">
        {stages.map((s, i) => (
          <Hint key={s.key} label={s.hint} side="bottom">
            <div className={`flex flex-col ${i === stages.length - 1 ? "text-signal" : ""}`}>
              <dt>{s.label}</dt>
              <dd className="tabular text-base font-bold">{s.count}</dd>
            </div>
          </Hint>
        ))}
      </dl>
    </div>
  );
}

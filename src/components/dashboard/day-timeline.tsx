import Link from "next/link";
import type { Call } from "./types";
import { Hint } from "../ui/hint";

const START = 8;
const END = 18;
const HOURS = Array.from({ length: END - START }, (_, i) => String(START + i).padStart(2, "0"));

const londonNow = () => {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(new Date());
  return Number(p.find((x) => x.type === "hour")?.value) + Number(p.find((x) => x.type === "minute")?.value) / 60;
};

/** "Your day": 08–18h with today's calls as blocks and a red line for now. */
export function DayTimeline({ calls }: { calls: Call[] }) {
  const pct = (h: number) => `${((Math.min(Math.max(h, START), END) - START) / (END - START)) * 100}%`;
  const now = londonNow();
  const blocks = calls.filter((c) => c.hour !== null && c.hour >= START - 1 && c.hour < END);
  return (
    <section aria-labelledby="day" className="flex flex-col gap-2.5">
      <h2 id="day" className="micro">
        Your day {blocks.length === 0 && <span className="font-normal normal-case tracking-normal">· no calls booked, a clear day for drafting</span>}
      </h2>
      <div className="relative grid h-16 grid-cols-10 border-y border-t-ink border-b-rule">
        {HOURS.map((h) => (
          <span key={h} className="border-l border-rule px-1.5 pt-1 text-[11px] text-ink-3 tabular">
            {h}
          </span>
        ))}
        {blocks.map((c, i) => (
          <div key={c.id} className="absolute top-6 bottom-2" style={{ left: pct(c.hour!), width: "max(5%, 4.5rem)" }}>
            <Hint label={c.title} side="top" className="absolute inset-0 flex">
              <Link
                href={c.accountId ? `/accounts/${c.accountId}/brief` : "/"}
                className={`flex w-full items-center overflow-hidden px-1.5 text-[11px] font-semibold whitespace-nowrap text-paper ${i === 0 ? "bg-signal" : "bg-ink"}`}
              >
                {c.meta.split(" · ")[0]} {c.who}
              </Link>
            </Hint>
          </div>
        ))}
        {now >= START && now <= END && (
          <span aria-hidden className="absolute -top-1.5 -bottom-1.5 w-px bg-signal" style={{ left: pct(now) }} />
        )}
      </div>
    </section>
  );
}

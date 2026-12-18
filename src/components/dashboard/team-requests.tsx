import Link from "next/link";
import type { Teammate } from "./types";
import { Empty, EmptyLink } from "../ui/section";

/** Compact team requests for the Today panel: square monogram, one request per line. */
export function TeamRequests({ team, max = 3 }: { team: Teammate[]; max?: number }) {
  // Round-robin across teammates so one busy person does not fill the panel.
  const rows: { t: Teammate; ti: number; r: Teammate["requests"][number] }[] = [];
  for (let k = 0; rows.length < max && team.some((t) => t.requests[k]); k++)
    team.forEach((t, ti) => t.requests[k] && rows.length < max && rows.push({ t, ti, r: t.requests[k] }));
  if (rows.length === 0) return <Empty action={<EmptyLink href="/team">Copy a request link</EmptyLink>}>No open requests. Colleagues can ask you for a contact without an account, using their own link.</Empty>;
  return (
    <ul className="flex flex-col gap-3">
      {rows.map(({ t, ti, r }) => (
        <li key={r.id}>
          <Link href={r.accountId ? `/accounts/${r.accountId}` : "/team"} className="grid grid-cols-[2.25rem_minmax(0,1fr)] items-center gap-3">
            <Monogram initials={t.initials} filled={ti === 0} size="sm" />
            <span className="min-w-0">
              <span className="block truncate">{r.text}</span>
              <span className="block truncate text-small text-ink-3">
                {t.name} · {r.meta.split(" · ")[0]}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Square typographic monogram. Filled (ink) for the first person, outlined for the rest. */
export function Monogram({ initials, filled, size = "sm" }: { initials: string; filled?: boolean; size?: "sm" | "lg" }) {
  const dims = size === "lg" ? "size-24 text-[2.5rem] tracking-[-0.04em]" : "size-9 text-[0.9375rem]";
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center font-display font-semibold ${dims} ${
        filled ? "bg-ink text-paper" : "border border-ink bg-paper text-ink"
      }`}
    >
      {initials}
    </span>
  );
}

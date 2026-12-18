import Link from "next/link";
import type { Suggestion } from "./types";
import { Empty, EmptyLink } from "../ui/section";

/** Worth a message: numbered, one line on why, the signal word on the right. */
export function Suggestions({ items }: { items: Suggestion[] }) {
  if (items.length === 0) return <Empty action={<EmptyLink href="/settings/drivers">Add a business driver</EmptyLink>}>No one stands out yet. A reason to write now, such as a deadline or a new role, makes people appear here.</Empty>;
  return (
    <ul className="stagger">
      {items.map((r, i) => (
        <li key={r.id} style={{ "--i": i } as React.CSSProperties}>
          <Link
            href={`/accounts/${r.accountId}`}
            className="row-mark grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-start gap-3.5 border-b border-rule px-3 py-3.5"
          >
            <span className="pt-0.5 text-[11px] text-ink-3 tabular">{String(i + 4).padStart(2, "0")}</span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="font-semibold">
                {r.org} {r.who && <span className="font-normal text-ink-3">· {r.who.split(",")[0]}</span>}
              </span>
              <span className="text-ink-2">{r.why}</span>
            </span>
            <span className="pt-0.5 text-[11px] font-semibold tracking-[0.08em] text-ink-3 uppercase">{r.signal}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

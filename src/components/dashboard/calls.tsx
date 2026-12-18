import Link from "next/link";
import type { Call } from "./types";
import { Empty } from "../ui/section";

export function Calls({ calls }: { calls: Call[] }) {
  if (calls.length === 0) return <Empty>No meetings in the next seven days.</Empty>;
  return (
    <div>
      {calls.map((c) => (
        <Link
          key={c.id}
          href={`/accounts/${c.accountId}`}
          className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-3 border-b border-rule py-3 transition-colors duration-(--duration-quick) hover:bg-hover"
        >
          <span className="tabular font-semibold">{c.day}</span>
          <span>
            {c.title}
            <br />
            <span className="text-small text-ink-3">{c.meta}</span>
          </span>
        </Link>
      ))}
    </div>
  );
}

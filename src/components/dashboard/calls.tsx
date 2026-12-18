import Link from "next/link";
import type { Call } from "@/lib/mock/dashboard";

export function Calls({ calls }: { calls: Call[] }) {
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

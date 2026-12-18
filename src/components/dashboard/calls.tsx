import Link from "next/link";
import type { Call } from "./types";
import { Empty, EmptyButton } from "../ui/section";
import { openLogCall } from "./../calls/launch";
import { LogCallButton } from "../calls/launch";

/** Meetings in the next seven days. The row opens the pre-call brief; Log call opens the call sheet. */
export function Calls({ calls }: { calls: Call[] }) {
  if (calls.length === 0) return <Empty action={<EmptyButton onClick={() => openLogCall()}>Log a call</EmptyButton>}>No meetings in the next seven days. Calls you log here and booked meetings show up with a brief.</Empty>;
  return (
    <div>
      {calls.map((c) => (
        <div key={c.id} className="grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-x-3 border-b border-rule transition-colors duration-(--duration-quick) hover:bg-hover">
          <span className="tabular py-3 font-semibold">{c.day}</span>
          <Link href={`/accounts/${c.accountId}/brief`} className="min-w-0 py-3">
            {c.title}
            <br />
            <span className="text-small text-ink-3">{c.meta}</span>
            <span className="micro mt-0.5 block text-ink-2">Brief →</span>
          </Link>
          <LogCallButton accountId={c.accountId} className="border-line px-3 text-small">
            Log call
          </LogCallButton>
        </div>
      ))}
    </div>
  );
}

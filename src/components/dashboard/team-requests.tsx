import Link from "next/link";
import type { Teammate } from "./types";
import { Empty } from "../ui/section";

/** Requests from account owners, grouped by teammate. */
export function TeamRequests({ team, perPerson = 2 }: { team: Teammate[]; perPerson?: number }) {
  if (team.length === 0) return <Empty>No open requests from the team.</Empty>;
  return (
    <div>
      {team.map((t) => (
        <div key={t.id} className="border-b border-rule pb-2">
          <div className="flex items-center gap-2.5 pt-4 pb-2">
            <span className="flex size-6 items-center justify-center rounded-full bg-rule text-[10px] font-semibold">{t.initials}</span>
            <span className="font-semibold">{t.name}</span>
            <span className="text-small text-ink-3">{t.role}</span>
          </div>
          {t.requests.slice(0, perPerson).map((r) => (
            <Link
              key={r.id}
              href={`/accounts/${r.accountId}`}
              className="flex flex-col py-2 pl-8.5 transition-colors duration-(--duration-quick) hover:bg-hover"
            >
              <span>{r.text}</span>
              <span className="text-small text-ink-3">{r.meta}</span>
            </Link>
          ))}
          {t.requests.length > perPerson && (
            <Link href="/team" className="block py-2 pl-8.5 text-small text-ink-3 hover:text-ink">
              +{t.requests.length - perPerson} more
            </Link>
          )}
        </div>
      ))}
    </div>
  );
}

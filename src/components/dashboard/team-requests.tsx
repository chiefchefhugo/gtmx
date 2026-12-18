import Link from "next/link";
import type { Teammate } from "@/lib/mock/dashboard";

/** Requests from account owners, grouped by teammate. */
export function TeamRequests({ team }: { team: Teammate[] }) {
  return (
    <div>
      {team.map((t) => (
        <div key={t.id} className="border-b border-rule pb-2">
          <div className="flex items-center gap-2.5 pt-4 pb-2">
            <span className="flex size-6 items-center justify-center rounded-full bg-rule text-[10px] font-semibold">{t.initials}</span>
            <span className="font-semibold">{t.name}</span>
            <span className="text-small text-ink-3">{t.role}</span>
          </div>
          {t.requests.map((r) => (
            <Link
              key={r.id}
              href={`/accounts/${r.accountId}`}
              className="flex flex-col py-2 pl-8.5 transition-colors duration-(--duration-quick) hover:bg-hover"
            >
              <span>{r.text}</span>
              <span className="text-small text-ink-3">{r.meta}</span>
            </Link>
          ))}
        </div>
      ))}
    </div>
  );
}

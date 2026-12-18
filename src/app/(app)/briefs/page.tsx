import type { Metadata } from "next";
import Link from "next/link";
import { PeriodSwitch } from "@/components/briefs/period-switch";
import { fmtDay } from "@/components/briefs/format";
import { Page } from "@/components/shell/page";
import { Empty, EmptyLink } from "@/components/ui/section";
import { getDb } from "@/server/db/client";
import { listBriefOwners, resolvePeriod } from "@/server/queries/briefs";

export const metadata: Metadata = { title: "Briefs" };

type Search = Promise<{ period?: string; from?: string; to?: string }>;

/** 06 Briefs: one account update per account owner. */
export default async function BriefsPage({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const period = resolvePeriod(sp.period, sp.from, sp.to);
  const owners = await listBriefOwners(await getDb(), period);
  const qs = `?period=${period.kind}${period.kind === "custom" ? `&from=${sp.from ?? ""}&to=${sp.to ?? ""}` : ""}`;
  return (
    <Page index={6} section="Briefs" title="Briefs" meta={`${fmtDay(period.from.toISOString())} to ${fmtDay(period.to.toISOString())}`}>
      <PeriodSwitch base="/briefs" kind={period.kind} from={sp.from} to={sp.to} />
      {owners.length === 0 ? (
        <Empty action={<EmptyLink href="/import">Import accounts</EmptyLink>}>No briefs yet. A brief is written per account owner, so it needs accounts with owners.</Empty>
      ) : (
        <ul className="stagger border-t border-ink">
          {owners.map((o, i) => (
            <li key={o.id} style={{ "--i": i } as React.CSSProperties}>
              <Link
                href={`/briefs/${o.id}${qs}`}
                className="row-mark grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-1 border-b border-rule px-3 py-4 sm:grid-cols-[1fr_8rem_8rem_8rem]"
              >
                <span className="flex flex-col">
                  <span className="font-display text-[1.375rem] font-semibold tracking-[-0.02em]">{o.name}</span>
                  <span className="text-small text-ink-3">{o.role ?? "Account owner"}</span>
                </span>
                <span className="tabular text-right sm:text-left">
                  <span className="font-display text-[1.75rem] font-semibold tracking-[-0.03em]">{o.accountCount}</span>
                  <span className="micro ml-2">accounts</span>
                </span>
                <span className="tabular text-small text-ink-2 max-sm:col-span-2">
                  {o.activeAccounts} active
                </span>
                <span className="tabular text-small text-ink-2 max-sm:col-span-2">
                  {o.interactions} {o.interactions === 1 ? "touch" : "touches"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}

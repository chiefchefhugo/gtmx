import type { Metadata } from "next";
import { AccountList } from "@/components/accounts/account-list";
import { Page } from "@/components/shell/page";
import { getDb } from "@/server/db/client";
import { countAccounts } from "@/server/queries/accounts";
import { MandateStrip } from "@/components/accounts/mandate-strip";
import { ButtonLink } from "@/components/ui/button";
import { listTeammates } from "@/server/queries/team";
import { mandateStrip } from "@/server/queries/mandates";
import { loadAccounts } from "./actions";
import type { LedgerParams } from "./filter";

export const metadata: Metadata = { title: "Accounts" };

type Props = { searchParams: Promise<LedgerParams> };

/** 02 Accounts: a ledger. One big figure, then a dense, quiet table. */
export default async function AccountsPage({ searchParams }: Props) {
  const sp = await searchParams;
  const { q = "", sort = "name" } = sp;
  const db = await getDb();
  const [first, total, strip, team] = await Promise.all([loadAccounts(sp), countAccounts(db), mandateStrip(db), listTeammates(db)]);
  return (
    <Page index={2} section="Accounts" meta={`${total.toLocaleString("en-GB")} accounts`}>
      <section aria-label="Overview" className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <h1 className="font-display text-[5.5rem] leading-[0.8] font-semibold tracking-[-0.05em] tabular sm:text-[9rem]">
          {total.toLocaleString("en-GB")}
        </h1>
        <span className="flex flex-col gap-1 pb-1">
          <span className="font-display text-[1.75rem] leading-[1.05] font-semibold tracking-[-0.02em]">
            accounts
            <br />
            on the ledger
          </span>
        </span>
        <span className="ml-auto pb-1">
          <ButtonLink href="/import">Import</ButtonLink>
        </span>
      </section>
      <MandateStrip rows={strip} active={sp.country?.toUpperCase() ?? null} />
      <AccountList
        initial={first}
        q={q}
        sort={sort}
        filters={{ owner: sp.owner ?? "", status: sp.status ?? "", starred: sp.starred === "1", country: sp.country?.toUpperCase() ?? "" }}
        team={team.map((t) => ({ id: t.id, name: t.name }))}
      />
    </Page>
  );
}

import type { Metadata } from "next";
import { AccountList } from "@/components/accounts/account-list";
import { Page } from "@/components/shell/page";
import { getDb } from "@/server/db/client";
import { countAccounts } from "@/server/queries/accounts";
import { loadAccounts } from "./actions";

export const metadata: Metadata = { title: "Accounts" };

type Props = { searchParams: Promise<{ q?: string; sort?: string }> };

/** 02 Accounts: a ledger. One big figure, then a dense, quiet table. */
export default async function AccountsPage({ searchParams }: Props) {
  const { q = "", sort = "name" } = await searchParams;
  const [first, total] = await Promise.all([loadAccounts({ q, sort }), countAccounts(await getDb())]);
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
      </section>
      <AccountList key={sort} initial={first} q={q} sort={sort} />
    </Page>
  );
}

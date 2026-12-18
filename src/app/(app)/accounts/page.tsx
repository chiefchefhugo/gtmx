import type { Metadata } from "next";
import { AccountList } from "@/components/accounts/account-list";
import { Page } from "@/components/shell/page";
import { getDb } from "@/server/db/client";
import { countAccounts } from "@/server/queries/accounts";
import { loadAccounts } from "./actions";

export const metadata: Metadata = { title: "Accounts" };

type Props = { searchParams: Promise<{ q?: string; sort?: string }> };

export default async function AccountsPage({ searchParams }: Props) {
  const { q = "", sort = "name" } = await searchParams;
  const [first, total] = await Promise.all([loadAccounts({ q, sort }), countAccounts(await getDb())]);
  return (
    <Page eyebrow={`${total.toLocaleString("en-GB")} accounts`} title="Accounts">
      <AccountList key={sort} initial={first} q={q} sort={sort} />
    </Page>
  );
}

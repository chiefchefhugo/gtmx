"use server";

import { getDb } from "@/server/db/client";
import { listAccounts, type AccountFilter } from "@/server/queries/accounts";
import type { AccountListItem, Page } from "@/lib/types";

const SORTS = new Set(["name", "recent", "mandate"]);

/** Next page of the accounts list (keyset paging). */
export async function loadAccounts(f: { q?: string; sort?: string; cursor?: string | null }): Promise<Page<AccountListItem>> {
  const filter: AccountFilter = {
    q: f.q?.slice(0, 120) || undefined,
    sort: SORTS.has(f.sort ?? "") ? (f.sort as AccountFilter["sort"]) : "name",
    cursor: f.cursor ?? null,
    limit: 60,
  };
  return listAccounts(await getDb(), filter);
}

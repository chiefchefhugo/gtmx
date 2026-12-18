"use server";

import { getDb } from "@/server/db/client";
import { listAccounts } from "@/server/queries/accounts";
import type { AccountListItem, Page } from "@/lib/types";
import { toFilter, type LedgerParams } from "./filter";

/** Next page of the accounts list (keyset paging). */
export async function loadAccounts(f: LedgerParams & { cursor?: string | null }): Promise<Page<AccountListItem>> {
  return listAccounts(await getDb(), { ...toFilter(f), cursor: f.cursor ?? null, limit: 60 });
}

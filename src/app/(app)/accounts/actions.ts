"use server";

import { getDb } from "@/server/db/client";
// review: Server Functions are reachable by a direct POST to any page (public ones too), so each one checks the session.
import { requireSession } from "@/server/auth/request";
import { listAccounts } from "@/server/queries/accounts";
import type { AccountListItem, Page } from "@/lib/types";
import { toFilter, type LedgerParams } from "./filter";

/** Next page of the accounts list (keyset paging). */
export async function loadAccounts(f: LedgerParams & { cursor?: string | null }): Promise<Page<AccountListItem>> {
  await requireSession();
  return listAccounts(await getDb(), { ...toFilter(f), cursor: f.cursor ?? null, limit: 60 });
}

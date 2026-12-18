import type { Metadata } from "next";
import { Compose } from "@/components/drafts/compose";
import { ContactPicker } from "@/components/drafts/contact-picker";
import { Page } from "@/components/shell/page";
import { getDb } from "@/server/db/client";
import { loadComposeContext, openDraftFor } from "@/server/drafting/queries";
import { isUuid } from "@/server/http";
import { suggestContacts } from "@/server/queries/dashboard";

export const metadata: Metadata = { title: "New draft" };

type Props = { searchParams: Promise<{ contactId?: string | string[] }> };

/**
 * /drafts/new?contactId=… opens the Letter and writes the first draft at once.
 * Without a contact it asks who to write to (suggestions first, then search).
 */
export default async function NewDraftPage({ searchParams }: Props) {
  const raw = (await searchParams).contactId;
  const contactId = Array.isArray(raw) ? raw[0] : raw;
  const db = await getDb();
  if (isUuid(contactId)) {
    const [ctx, resumeId] = await Promise.all([loadComposeContext(db, contactId), openDraftFor(db, contactId)]);
    if (ctx) return <Compose key={contactId} ctx={ctx} resumeId={resumeId} />;
  }
  const suggested = (await suggestContacts(db, new Date(), 6)).filter((s) => s.contactId);
  return (
    <Page index={3} section="Drafts · New" title="Who to write to">
      <ContactPicker suggested={suggested} />
    </Page>
  );
}

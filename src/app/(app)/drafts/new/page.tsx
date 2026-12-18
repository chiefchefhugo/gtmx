import type { Metadata } from "next";
import { Compose } from "@/components/drafts/compose";
import { ContactPicker } from "@/components/drafts/contact-picker";
import { Page } from "@/components/shell/page";
import { getDb } from "@/server/db/client";
import { loadComposeContext, openDraftFor } from "@/server/drafting/queries";
import { isUuid } from "@/server/http";
import { suggestContacts } from "@/server/queries/dashboard";

export const metadata: Metadata = { title: "New draft" };

type Props = { searchParams: Promise<{ contactId?: string | string[]; angle?: string | string[]; replyTo?: string | string[] }> };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * /drafts/new?contactId=… opens the Letter and writes the first draft at once.
 * Without a contact it asks who to write to (suggestions first, then search).
 */
export default async function NewDraftPage({ searchParams }: Props) {
  const sp = await searchParams;
  const contactId = one(sp.contactId);
  // stream: inbound. "Write follow-up" from No reply: ?angle=follow_up&replyTo=<interactionId>.
  // The draft is generated here, on open, never in advance.
  const angle = one(sp.angle);
  const replyTo = one(sp.replyTo);
  const db = await getDb();
  if (isUuid(contactId)) {
    const [ctx, resumeId] = await Promise.all([loadComposeContext(db, contactId), openDraftFor(db, contactId)]);
    if (ctx)
      return (
        <Compose
          key={`${contactId}:${replyTo ?? ""}`}
          ctx={ctx}
          resumeId={replyTo ? null : resumeId}
          initialAngle={angle && /^[a-z_]{2,30}$/.test(angle) ? angle : undefined}
          replyTo={isUuid(replyTo) ? replyTo : undefined}
        />
      );
  }
  const suggested = (await suggestContacts(db, new Date(), 6)).filter((s) => s.contactId);
  return (
    <Page index={3} section="Drafts · New" title="Who to write to">
      <ContactPicker suggested={suggested} />
    </Page>
  );
}

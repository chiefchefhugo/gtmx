import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Compose } from "@/components/drafts/compose";
import { toDTO, type DraftDTO, type VersionDTO } from "@/components/drafts/types";
import { getDb } from "@/server/db/client";
import { getDraft, loadComposeContext } from "@/server/drafting/queries";
import { isUuid } from "@/server/http";

type Props = { params: Promise<{ id: string }> };

const load = cache(async (id: string) => {
  if (!isUuid(id)) return null;
  const db = await getDb();
  const d = await getDraft(db, id);
  if (!d || !d.draft.contactId) return null;
  const ctx = await loadComposeContext(db, d.draft.contactId);
  return ctx ? { ...d, ctx } : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const d = await load((await params).id);
  return { title: d ? `Draft to ${d.ctx.contact.fullName}` : "Draft" };
}

export default async function DraftPage({ params }: Props) {
  const d = await load((await params).id);
  if (!d) notFound();
  return (
    <Compose
      key={d.draft.id}
      ctx={d.ctx}
      initial={{ draft: toDTO<DraftDTO>(d.draft), versions: toDTO<VersionDTO[]>(d.versions), sentAt: d.sentAt?.toISOString() ?? null }}
    />
  );
}

import type { Metadata } from "next";
import { Page } from "@/components/shell/page";
import { Empty } from "@/components/ui/section";

export const metadata: Metadata = { title: "New draft" };

export default function NewDraftPage() {
  return (
    <Page index={3} section="Drafts · New" title="New draft">
      <Empty>Composer: pick a person and a channel. Built next.</Empty>
    </Page>
  );
}

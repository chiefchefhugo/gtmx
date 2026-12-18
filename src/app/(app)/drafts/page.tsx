import type { Metadata } from "next";
import { Page } from "@/components/shell/page";
import { Empty } from "@/components/ui/section";

export const metadata: Metadata = { title: "Drafts" };

export default function DraftsPage() {
  return (
    <Page index={3} section="Drafts" title="Drafts">
      <Empty>Drafts in progress will live here.</Empty>
    </Page>
  );
}

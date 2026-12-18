import type { Metadata } from "next";
import { Page } from "@/components/shell/page";
import { Empty } from "@/components/ui/section";

export const metadata: Metadata = { title: "Briefs" };

export default function BriefsPage() {
  return (
    <Page index={6} section="Briefs" title="Briefs">
      <Empty>Account update briefs per account owner.</Empty>
    </Page>
  );
}

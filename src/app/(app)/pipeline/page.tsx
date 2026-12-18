import type { Metadata } from "next";
import { Page } from "@/components/shell/page";
import { Empty } from "@/components/ui/section";

export const metadata: Metadata = { title: "Pipeline" };

export default function PipelinePage() {
  return (
    <Page title="Pipeline">
      <Empty>Five columns: booked, held, opportunity, proposal, won or lost.</Empty>
    </Page>
  );
}

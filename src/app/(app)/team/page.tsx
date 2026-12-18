import type { Metadata } from "next";
import { Page } from "@/components/shell/page";
import { Empty } from "@/components/ui/section";

export const metadata: Metadata = { title: "Team" };

export default function TeamPage() {
  return (
    <Page title="Team">
      <Empty>Requests from your team, grouped by person.</Empty>
    </Page>
  );
}

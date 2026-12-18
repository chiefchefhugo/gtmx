import type { Metadata } from "next";
import { Page } from "@/components/shell/page";
import { Empty } from "@/components/ui/section";

export const metadata: Metadata = { title: "Accounts" };

export default function AccountsPage() {
  return (
    <Page title="Accounts">
      <Empty>Account list arrives with the import. Built next.</Empty>
    </Page>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { ImportWizard } from "@/components/import/import-wizard";
import { Page } from "@/components/shell/page";

export const metadata: Metadata = { title: "Import" };

/** Import wizard: 01 Upload, 02 Map, 03 Review. */
export default function ImportPage() {
  return (
    <Page index={2} section="Accounts · Import">
      <header className="flex flex-col gap-4">
        <Link href="/accounts" className="micro self-start hover:text-ink">
          ← Accounts
        </Link>
        <h1 className="font-display text-[3rem] leading-[0.92] font-semibold tracking-[-0.045em] sm:text-[5.5rem]">Import</h1>
      </header>
      <ImportWizard />
    </Page>
  );
}

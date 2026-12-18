import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Page } from "@/components/shell/page";
import { Empty, Section } from "@/components/ui/section";
import { accountsById } from "@/lib/mock/dashboard";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: accountsById[id]?.name ?? "Account" };
}

export default async function AccountPage({ params }: Props) {
  const { id } = await params;
  const account = accountsById[id];
  if (!account) notFound();
  return (
    <Page eyebrow={account.country} title={account.name}>
      <Link href="/accounts" className="-mt-4 text-small text-ink-3 hover:text-ink">
        ← Accounts
      </Link>
      <dl className="grid grid-cols-2 gap-6 border-b border-rule pb-6 sm:grid-cols-4">
        <div>
          <dt className="eyebrow text-ink-3">Owner</dt>
          <dd className="pt-1 font-semibold">{account.owner}</dd>
        </div>
      </dl>
      <Section id="timeline" title="Timeline">
        <Empty>Every email, call and LinkedIn touch will show here.</Empty>
      </Section>
    </Page>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RequestForm } from "@/components/request/form";
import { getDb } from "@/server/db/client";
import { getTeammateByToken } from "@/server/queries/team";
import { getSenderSettings } from "@/server/drafting/sender";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Request", robots: { index: false, follow: false } };

/** Public, no-login request page. Reveals only the teammate's own name. */
export default async function RequestPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = await getDb();
  const tm = await getTeammateByToken(db, token);
  if (!tm) notFound();
  // The owner's first name only (Settings profile, else the "me" teammate).
  const owner = (await getSenderSettings(db)).firstName ?? "us";
  const first = tm.name.trim().split(/\s+/)[0];
  return (
    <div className="grid min-h-dvh grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="flex flex-col justify-between gap-16 bg-ink px-6 pt-[calc(2.5rem+env(safe-area-inset-top))] pb-10 text-paper sm:px-12 lg:px-16 lg:py-16">
        <div className="flex items-center gap-2.5">
          <span aria-hidden className="size-3.5 bg-signal" />
          <span className="font-display text-xl font-bold tracking-[-0.02em]">GTMx</span>
        </div>
        <div className="flex flex-col gap-6">
          <p className="micro !text-paper/70">Hello, {first}</p>
          <h1 className="font-display text-[2.75rem] leading-[0.95] font-semibold tracking-[-0.04em] sm:text-[3.75rem] lg:text-[4.5rem]">
            Ask {owner} for help with an account.
          </h1>
          <p className="max-w-md text-[1rem] leading-relaxed text-paper/75">
            Say which account, what you need and by when. It lands on the list, no login needed.
          </p>
        </div>
        <p className="hidden text-small text-paper/60 lg:block">Only you can see this page. Your name is the only thing it shows.</p>
      </aside>
      <main className="flex items-center bg-paper px-6 py-10 sm:px-12 lg:px-16 lg:py-16">
        <RequestForm token={token} name={first} owner={owner} />
      </main>
    </div>
  );
}

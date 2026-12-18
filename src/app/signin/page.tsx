import "@/components/onboarding/onboarding.css"; // onboarding stream
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDb } from "@/server/db/client";
import { authEnabled, m365Mode } from "@/server/auth/config";
import { getOwner } from "@/server/auth/owner";
import { currentSession } from "@/server/auth/request";
import { safeNext } from "@/server/auth/routes";
import { oauthConfig } from "@/server/integrations/m365/oauth";
import { SignInForm } from "./signin-form";
import { isHosted } from "@/server/deploy/env";

export const metadata: Metadata = { title: "Sign in", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  microsoft_mismatch: "Wrong Microsoft account.",
  microsoft_not_linked: "Microsoft not linked. Use your passphrase.",
  state: "Sign-in expired. Try again.",
  denied: "Cancelled.",
  error: "Sign-in failed. Try again.",
  rate: "Too many attempts. Wait a few minutes.",
  session: "Sign in first.",
};

/** Sign-in and first-run passphrase setup. Lives outside the (app) group: no shell, no data. */
export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : null);
  const db = await getDb();
  const owner = await getOwner(db);
  const setUp = !!owner?.passphraseHash;
  if (setUp && authEnabled() && (await currentSession())) redirect(next);
  if (!authEnabled() && setUp) redirect(next);
  const microsoft = m365Mode() === "graph" && !!oauthConfig() && !!owner?.microsoftUserId;
  const err = typeof sp.error === "string" ? ERRORS[sp.error] : undefined;
  // deploy: hosted deploys never offer first-run setup (the passphrase comes from GTMX_OWNER_PASSPHRASE).
  const locked = !setUp && isHosted();

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[85rem] flex-col px-5 pt-6 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-8 lg:px-10 lg:pt-10">
      <div className="micro flex justify-between border-b border-ink pb-2.5">
        <span>00 — {setUp ? "Sign in" : "First run"}</span>
      </div>

      <div className="grid flex-1 grid-cols-1 content-center gap-10 py-10 lg:grid-cols-12 lg:items-end lg:gap-x-10 lg:py-16">
        <div className="signin-rise flex flex-col gap-6 lg:col-span-7 lg:gap-10">
          <h1 className="font-display flex items-end font-bold leading-[0.78] tracking-[-0.065em] text-[clamp(6rem,29vw,9.5rem)] lg:text-[17rem]">
            <span className="sr-only">GTMx</span>
            <span aria-hidden>GTMx</span>
            <span aria-hidden className="mb-[0.05em] ml-[0.05em] inline-block size-[0.17em] bg-signal" />
          </h1>
          <p className="max-w-lg font-display text-[1.375rem] leading-[1.2] font-medium tracking-[-0.02em] lg:text-[2rem]">
            {setUp ? "Who to contact. What to say." : "Choose a passphrase."}
          </p>
        </div>

        <div className="signin-rise signin-rise-2 lg:col-span-4 lg:col-start-9">
          {locked ? (
            <div className="flex flex-col gap-3 border-t border-ink pt-5" role="status">
              <p className="micro">Not configured</p>
              <p className="text-[1rem] text-ink-2">
                Set <code>GTMX_OWNER_PASSPHRASE</code> and redeploy.
              </p>
            </div>
          ) : (
            <SignInForm mode={setUp ? "signin" : "setup"} next={next} microsoft={microsoft} initialError={err} />
          )}
        </div>
      </div>

      <footer className="micro flex items-center justify-between border-t border-rule pt-3">
        <span>Private workspace</span>
      </footer>
    </main>
  );
}

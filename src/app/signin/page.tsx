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
  microsoft_mismatch: "That Microsoft account is not the one linked to GTMx.",
  microsoft_not_linked: "Microsoft sign-in works after you connect Microsoft 365 in Settings. Use your passphrase.",
  state: "The Microsoft sign-in expired. Try again.",
  denied: "Microsoft sign-in was cancelled.",
  error: "Microsoft sign-in did not complete. Try again or use your passphrase.",
  rate: "Too many attempts. Wait a few minutes.",
  session: "Sign in first, then connect Microsoft 365.",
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
    <main className="mx-auto flex min-h-dvh w-full max-w-[85rem] flex-col px-5 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-8 lg:px-10 lg:pt-10">
      <div className="micro flex justify-between border-b border-ink pb-2.5">
        <span>00 — {setUp ? "Sign in" : "First run"}</span>
        <span className="max-sm:hidden">One owner · one workspace</span>
      </div>

      <div className="grid flex-1 grid-cols-1 content-center gap-10 py-10 lg:grid-cols-12 lg:items-end lg:gap-x-10 lg:py-16">
        <div className="signin-rise flex flex-col gap-6 lg:col-span-7 lg:gap-10">
          <h1 className="font-display flex items-end font-bold leading-[0.78] tracking-[-0.065em] text-[clamp(6rem,29vw,9.5rem)] lg:text-[17rem]">
            <span className="sr-only">GTMx</span>
            <span aria-hidden>GTMx</span>
            <span aria-hidden className="mb-[0.05em] ml-[0.05em] inline-block size-[0.17em] bg-signal" />
          </h1>
          <p className="max-w-lg font-display text-[1.375rem] leading-[1.2] font-medium tracking-[-0.02em] lg:text-[2rem]">
            {setUp ? "Know who to contact today, and what to say." : "Choose a passphrase. It is the only key to your workspace."}
          </p>
        </div>

        <div className="signin-rise signin-rise-2 lg:col-span-4 lg:col-start-9">
          {locked ? (
            <div className="flex flex-col gap-3 border-t border-ink pt-5" role="status">
              <p className="micro">Not configured yet</p>
              <p className="text-[1rem] leading-relaxed text-ink-2">
                This workspace has no owner passphrase. In Vercel, add <code>GTMX_OWNER_PASSPHRASE</code> under Settings, Environment
                Variables, then redeploy. See docs/DEPLOY.md.
              </p>
            </div>
          ) : (
            <SignInForm mode={setUp ? "signin" : "setup"} next={next} microsoft={microsoft} initialError={err} />
          )}
        </div>
      </div>

      <footer className="micro flex items-center justify-between border-t border-rule pt-3">
        <span>Private workspace</span>
        <span className="max-sm:hidden">{isHosted() ? "Your data stays in your own database" : "Your data stays on this machine"}</span>
      </footer>
    </main>
  );
}

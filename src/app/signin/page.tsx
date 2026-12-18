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
    <main className="mx-auto flex min-h-dvh w-full max-w-[85rem] flex-col px-5 pt-6 pb-10 sm:px-8 lg:px-10 lg:pt-10">
      <div className="micro flex justify-between border-b border-ink pb-2.5">
        <span>00 — {setUp ? "Sign in" : "First run"}</span>
        <span className="max-sm:hidden">Private workspace · one owner</span>
      </div>
      <div className="grid flex-1 grid-cols-1 gap-12 pt-12 lg:grid-cols-12 lg:pt-24">
        <div className="flex flex-col gap-6 lg:col-span-6">
          <div className="flex items-center gap-2.5">
            <span aria-hidden className="size-3.5 bg-signal" />
            <span className="font-display text-xl font-bold tracking-[-0.02em]">GTMx</span>
          </div>
          <h1 className="font-display text-[3.5rem] leading-[0.95] font-semibold tracking-[-0.04em] lg:text-[5.5rem]">
            {setUp ? "Welcome back." : "Lock your workspace."}
          </h1>
          <p className="max-w-md text-[1rem] leading-relaxed text-ink-2">
            {setUp
              ? isHosted()
                ? "Your accounts, notes and drafts stay in your private database. Sign in to continue."
                : "Your accounts, notes and drafts stay on this machine. Sign in to continue."
              : locked
                ? "Waiting for its owner passphrase."
                : "Choose a passphrase. GTMx asks for it on every new device, and keeps you signed in for 30 days."}
          </p>
        </div>
        <div className="lg:col-span-5 lg:col-start-8">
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
    </main>
  );
}

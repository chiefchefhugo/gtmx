import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDb } from "@/server/db/client";
import { currentSession } from "@/server/auth/request";
import { publicOrigin, SCOPE_LABELS, SCOPES, type Scope } from "@/server/mcp/config";
import { connectorEnabled, validateAuthorize } from "@/server/mcp/oauth";
import { authorizeParamsFrom } from "@/server/mcp/http";
import { headers } from "next/headers";

export const metadata: Metadata = { title: "Connect Claude", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

function Frame({ step, children }: { step: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[85rem] flex-col px-5 pt-[calc(1.5rem+env(safe-area-inset-top))] pb-10 sm:px-8 lg:px-10 lg:pt-10">
      <div className="micro flex justify-between border-b border-ink pb-2.5">
        <span>00 — {step}</span>
        <span className="max-sm:hidden">Claude connector · drafts only</span>
      </div>
      {children}
    </main>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <span aria-hidden className="size-3.5 bg-signal" />
      <span className="font-display text-xl font-bold tracking-[-0.02em]">GTMx</span>
    </div>
  );
}

/**
 * mcp stream: OAuth consent screen for the Claude connector. Reached only when signed in (the access gate
 * redirects to /signin first). Shows who is asking, where the code goes, and exactly what is allowed.
 */
export default async function AuthorizePage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const h = await headers();
  const here = `/oauth/authorize?${new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : []))).toString()}`;
  if (!(await currentSession())) redirect(`/signin?next=${encodeURIComponent(here)}`);
  const db = await getDb();
  const origin = publicOrigin({ url: `http://${h.get("host") ?? "localhost"}/`, headers: h });

  if (!(await connectorEnabled(db))) {
    return (
      <Frame step="Connector off">
        <div className="flex flex-col gap-6 pt-12 lg:pt-24">
          <Brand />
          <h1 className="font-display text-[2.5rem] leading-[1] font-semibold tracking-[-0.04em] lg:text-[4rem]">The Claude connector is off.</h1>
          <p className="max-w-md text-ink-2">Turn it on in Settings, Claude connector, then connect again from Claude.</p>
          <a href="/settings#connector" className="flex min-h-11 items-center font-semibold underline underline-offset-4">
            Open Settings
          </a>
        </div>
      </Frame>
    );
  }

  const check = await validateAuthorize(db, authorizeParamsFrom((k) => one(sp[k])), origin);
  if (!check.ok) {
    if (check.redirect) redirect(check.redirect);
    return (
      <Frame step="Cannot connect">
        <div className="flex flex-col gap-6 pt-12 lg:pt-24">
          <Brand />
          <h1 className="font-display text-[2.5rem] leading-[1] font-semibold tracking-[-0.04em] lg:text-[4rem]">This request cannot be approved.</h1>
          <p role="alert" className="max-w-xl border-l-2 border-ink bg-warm px-4 py-3 font-medium">
            {check.description}
          </p>
          <p className="max-w-md text-ink-2">Nothing was shared. In Claude, remove the GTMx connector and add it again with the address shown in GTMx Settings.</p>
        </div>
      </Frame>
    );
  }

  const v = check.value;
  const clientHost = v.client.kind === "cimd" ? new URL(v.client.clientId).host : null;
  const optional = v.scopes.filter((s) => s !== SCOPES.read);
  const hidden: [string, string][] = Object.entries(authorizeParamsFrom((k) => one(sp[k]))).filter((e): e is [string, string] => typeof e[1] === "string");

  return (
    <Frame step="Connect Claude">
      <div className="grid flex-1 grid-cols-1 gap-12 pt-12 lg:grid-cols-12 lg:pt-24">
        <div className="flex flex-col gap-6 lg:col-span-6">
          <Brand />
          <h1 className="font-display text-[2.5rem] leading-[1] font-semibold tracking-[-0.04em] lg:text-[4.25rem]">Claude wants to read your accounts and save drafts.</h1>
          <p className="max-w-md text-[1.125rem] leading-relaxed font-semibold">It can never send email.</p>
          <p className="max-w-md leading-relaxed text-ink-2">
            Your own Claude writes the messages. GTMx gives it what it needs to write them well and keeps each one as a draft for you to review and send yourself.
          </p>
        </div>
        <form method="post" action="/api/oauth/authorize" className="flex flex-col gap-6 border-t border-ink pt-6 lg:col-span-5 lg:col-start-8">
          {hidden.map(([k, val]) => (
            <input key={k} type="hidden" name={k} value={val} />
          ))}
          <dl className="flex flex-col">
            <div className="grid grid-cols-[7.5rem_1fr] gap-4 border-b border-rule py-3">
              <dt className="micro pt-0.5">App</dt>
              <dd className="min-w-0 break-words font-semibold">
                {v.client.clientName}
                {clientHost && <span className="block text-small font-normal text-ink-3">Identified by {clientHost}</span>}
              </dd>
            </div>
            <div className="grid grid-cols-[7.5rem_1fr] gap-4 border-b border-rule py-3">
              <dt className="micro pt-0.5">Returns to</dt>
              <dd className="min-w-0 break-words font-semibold" data-testid="redirect-host">
                {v.redirectHost}
              </dd>
            </div>
          </dl>
          {v.loopback && (
            <p role="note" className="border-l-2 border-ink bg-warm px-4 py-3 text-small">
              This app runs on your own computer (Claude Code). Approve only if you started this connection yourself just now.
            </p>
          )}
          <fieldset className="flex flex-col gap-1">
            <legend className="micro pb-2">Allow Claude to</legend>
            <input type="hidden" name="grant" value={SCOPES.read} />
            <p className="flex min-h-11 items-start gap-3 py-2">
              <span aria-hidden className="mt-1.5 size-2 shrink-0 bg-ink" />
              <span>{SCOPE_LABELS[SCOPES.read]}</span>
            </p>
            {optional.map((s: Scope) => (
              <label key={s} className="flex min-h-11 cursor-pointer items-start gap-3 py-2">
                <input type="checkbox" name="grant" value={s} defaultChecked className="mt-1 size-4 shrink-0 accent-ink" />
                <span>{SCOPE_LABELS[s]}</span>
              </label>
            ))}
          </fieldset>
          <p className="border-t border-rule pt-3 text-small text-ink-2">
            Claude sees only what a tool returns to it. No tool can send email or LinkedIn messages. You can disconnect it at any time in Settings, Claude connector.
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <button type="submit" name="decision" value="allow" className="inline-flex h-11 items-center justify-center bg-ink px-5 font-semibold text-paper transition-colors duration-(--duration-quick) hover:bg-ink-2">
              Allow
            </button>
            <button type="submit" name="decision" value="deny" className="inline-flex h-11 items-center justify-center border border-ink px-5 font-semibold text-ink transition-colors duration-(--duration-quick) hover:bg-ink hover:text-paper">
              Deny
            </button>
          </div>
        </form>
      </div>
    </Frame>
  );
}

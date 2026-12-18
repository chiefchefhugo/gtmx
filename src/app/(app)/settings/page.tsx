import type { Metadata } from "next";
import { Page } from "@/components/shell/page";
import { getDb } from "@/server/db/client";
import { authEnabled } from "@/server/auth/config";
import { isSetUp } from "@/server/auth/owner";
import { getProfile } from "@/server/auth/profile";
import { countSessions } from "@/server/auth/session";
import { m365Status } from "@/server/integrations/m365/status";
import { getAiUsage } from "@/server/integrations/ai";
import * as S from "@/server/db/schema";
import { DELETE_CONFIRMATION } from "@/server/security/data";
import { DataSection, FollowUpsForm, M365Actions, ProfileForm, SecuritySection, StyleCardButton } from "./forms";
import { getNoReplyDays } from "@/server/followups/noreply";
import { AddinSection } from "@/components/addin/settings-section";
import { listAddinDevices } from "@/server/addin/tokens";
import { headers } from "next/headers";
import { ConnectorSection } from "@/components/connector/settings-section";
import { connectorEnabled, listConnections } from "@/server/mcp/oauth";
import { publicOrigin, resourceUrl } from "@/server/mcp/config";
import { WelcomeLinks } from "@/components/onboarding/welcome-links"; // onboarding stream
import { isDemoMode } from "@/server/onboarding/state";

export const metadata: Metadata = { title: "Settings" };

const monthName = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long" });
const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const M365_MESSAGES: Record<string, string> = {
  connected: "Connected",
  not_configured: "Not set up. IT must register the app.",
  denied: "Cancelled",
  state: "Sign-in expired. Try again.",
  error: "Failed. Try again.",
};

const SECTIONS = [
  ["profile", "Profile"],
  ["followups", "Follow-ups"],
  ["m365", "Microsoft 365"],
  ["ai", "AI"],
  ["data", "Data"],
  ["security", "Security"],
  ["outlook", "Outlook add-in"],
  ["connector", "Claude connector"],
] as const;

function Block({ id, n, title, children }: { id: string; n: number; title: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="grid scroll-mt-24 grid-cols-1 gap-6 border-t border-ink pt-5 lg:grid-cols-12 lg:gap-10">
      <div className="flex flex-col gap-2 lg:col-span-4">
        <span className="micro tabular">{String(n).padStart(2, "0")}</span>
        <h2 id={`${id}-h`} className="font-display text-[1.75rem] leading-tight font-semibold tracking-[-0.03em]">
          {title}
        </h2>
      </div>
      <div className="flex min-w-0 flex-col gap-5 lg:col-span-8">{children}</div>
    </section>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_1fr] gap-4 border-b border-rule py-3 sm:grid-cols-[11rem_1fr]">
      <dt className="micro pt-0.5">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

/** Settings: a quiet index of six numbered blocks, like the back matter of a magazine. */
export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const db = await getDb();
  const h = await headers();
  const connectorUrl = resourceUrl(publicOrigin({ url: `http://${h.get("host") ?? "localhost:3000"}/`, headers: h }));
  const [profile, m365, sessions, hasPassphrase, usage, [voice], noReplyDays, addinDevices, mcpEnabled, mcpClients] = await Promise.all([
    getProfile(db),
    m365Status(db),
    countSessions(db),
    isSetUp(db),
    getAiUsage(db),
    db.select({ updatedAt: S.voiceProfiles.styleCardUpdatedAt, card: S.voiceProfiles.styleCard }).from(S.voiceProfiles).limit(1),
    getNoReplyDays(db),
    listAddinDevices(db),
    connectorEnabled(db),
    listConnections(db),
  ]);
  const aiMode = process.env.GTMX_AI_MODE ?? "stub";
  const usd = (n: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
  const usedPct = usage.budgetUsd > 0 ? Math.min(100, (usage.spendUsd / usage.budgetUsd) * 100) : usage.spendUsd > 0 ? 100 : 0;
  const notice = typeof sp.m365 === "string" ? M365_MESSAGES[sp.m365] : undefined;

  return (
    <Page index={7} section="Settings" title="Settings">
      {/* polish stream: one swipeable line on a phone instead of four wrapped rows. */}
      <nav aria-label="Settings sections" className="no-scrollbar -mx-5 -mt-4 flex gap-x-6 gap-y-2 overflow-x-auto px-5 whitespace-nowrap sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 lg:-mt-6">
        {SECTIONS.map(([id, label], i) => (
          <a key={id} href={`#${id}`} className="flex min-h-11 items-center gap-1.5 text-ink-2 transition-colors duration-(--duration-quick) hover:text-ink">
            <span className="text-[11px] text-ink-3 tabular">{String(i + 1).padStart(2, "0")}</span>
            {label}
          </a>
        ))}
        {/* library stream */}
        <a href="/settings/library" className="flex min-h-11 items-center gap-1.5 text-ink-2 transition-colors duration-(--duration-quick) hover:text-ink">
          Product library →
        </a>
        {/* drivers */}
        <a href="/settings/drivers" className="flex min-h-11 items-center gap-1.5 text-ink-2 transition-colors duration-(--duration-quick) hover:text-ink">
          Business drivers →
        </a>
      </nav>

      <div className="flex flex-col gap-14">
        <Block id="profile" n={1} title="Profile">
          <ProfileForm initial={profile} />
          <WelcomeLinks demo={isDemoMode()} />
        </Block>

        <Block id="followups" n={2} title="Follow-ups">
          <FollowUpsForm initial={noReplyDays} />
        </Block>

        <Block id="m365" n={3} title="Microsoft 365">
          {notice && (
            <p role="status" className="border-l-2 border-ink bg-warm px-4 py-3 font-medium">
              {notice}
            </p>
          )}
          <dl>
            <Fact label="Status">
              <span className="inline-flex items-center gap-2">
                <span aria-hidden className={`size-1.5 rounded-full ${m365.connected ? "bg-ok" : "bg-ink-3"}`} />
                {m365.mode === "stub"
                  ? "Off"
                  : m365.connected
                    ? m365.account?.email ?? "Connected"
                    : m365.configured
                      ? "Ready to connect"
                      : "Waiting for IT"}
              </span>
            </Fact>
            <Fact label="Last sync">{m365.lastSyncAt ? when.format(new Date(m365.lastSyncAt)) : "Never"}</Fact>
            {m365.connectedAt && <Fact label="Connected since">{when.format(new Date(m365.connectedAt))}</Fact>}
          </dl>
          <div className="flex flex-col gap-2 bg-warm p-5">
            <span className="micro">Reads</span>
            <ul className="flex flex-col gap-1">
              <li><strong className="font-semibold">Inbox and Sent</strong> <span className="text-ink-3">sender, subject, date, new text</span></li>
              <li><strong className="font-semibold">Free/busy</strong> <span className="text-ink-3">no meeting titles</span></li>
              <li><strong className="font-semibold">Directory</strong> <span className="text-ink-3">names, emails</span></li>
            </ul>
            <p className="border-t border-rule pt-2 font-semibold">Read-only. Never sends or changes anything.</p>
          </div>
          <M365Actions mode={m365.mode} configured={m365.configured} connected={m365.connected} />
        </Block>

        <Block id="ai" n={4} title="AI">
          <dl>
            <Fact label="Mode">{aiMode === "stub" ? "Off (placeholder drafts)" : aiMode}</Fact>
            <Fact label="This month">
              <span className="tabular">
                {usd(usage.spendUsd)} of {usd(usage.budgetUsd)} · {usage.calls} {usage.calls === 1 ? "call" : "calls"}
              </span>
            </Fact>
          </dl>
          <div className="flex flex-col gap-2">
            <div
              role="meter"
              aria-label="AI budget used this month"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(usedPct)}
              className="h-1.5 w-full bg-rule"
            >
              <div className={`h-full origin-left ${usage.overBudget ? "bg-signal" : "bg-ink"}`} style={{ width: `${usedPct}%` }} />
            </div>
            <p className="text-small text-ink-3 tabular">
              {usage.hardStop
                ? "Paused until next month"
                : usage.overBudget
                  ? "Over budget: background work paused"
                  : `${usd(usage.remainingUsd)} left · ${monthName.format(new Date(`${usage.month}-01T00:00:00Z`))}`}
            </p>
          </div>
          <div className="flex flex-col gap-3 border-t border-rule pt-4">
            <span className="micro">Style card</span>
            <p className="text-ink-2">
              {voice?.card ? (voice.updatedAt ? `Rebuilt ${when.format(new Date(voice.updatedAt))}` : "Learned") : "Not learned"}
            </p>
            <StyleCardButton />
          </div>
        </Block>

        <Block id="data" n={5} title="Data">
          <DataSection confirmation={DELETE_CONFIRMATION} />
        </Block>

        <Block id="security" n={6} title="Security">
          <dl>
            <Fact label="Sign-in">{authEnabled() ? "On" : "Off"}</Fact>
            <Fact label="Signed-in devices">{authEnabled() ? sessions : "—"}</Fact>
          </dl>
          <SecuritySection hasPassphrase={hasPassphrase} authOn={authEnabled()} />
        </Block>

        {/* outlook stream */}
        <Block id="outlook" n={7} title="Outlook add-in">
          <AddinSection initial={addinDevices} />
        </Block>

        {/* mcp stream */}
        <Block id="connector" n={8} title="Claude connector">
          <ConnectorSection url={connectorUrl} initialEnabled={mcpEnabled} initialClients={mcpClients} />
        </Block>
      </div>
    </Page>
  );
}

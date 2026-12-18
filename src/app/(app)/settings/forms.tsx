"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

const input =
  "h-11 w-full border border-line bg-paper px-3 text-[1rem] text-ink transition-colors duration-(--duration-quick) placeholder:text-ink-3 hover:border-ink-3 focus:border-ink focus:outline-none sm:text-body";

type Result = { ok: boolean; message: string } | null;

async function send(url: string, method: string, body?: unknown): Promise<{ ok: boolean; error?: string; data?: unknown }> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, error: (data as { error?: string }).error, data };
}

function Status({ r }: { r: Result }) {
  return (
    <p role="status" aria-live="polite" className={`min-h-5 text-small font-medium ${r && !r.ok ? "text-signal" : "text-ink-2"}`}>
      {r?.message}
    </p>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-2">
      <span className="micro">{label}</span>
      {children}
      {hint && <span className="text-small text-ink-3">{hint}</span>}
    </label>
  );
}

const ZONES = ["Europe/London", "Europe/Helsinki", "Europe/Stockholm", "Europe/Berlin", "Europe/Paris", "UTC"];

export function ProfileForm({ initial }: { initial: { name: string; emailSignature: string; defaultLanguage: "en" | "fi"; timeZone: string; sells?: string } }) {
  const [p, setP] = useState(initial);
  const [r, setR] = useState<Result>(null);
  const [busy, setBusy] = useState(false);
  const zones = ZONES.includes(p.timeZone) ? ZONES : [p.timeZone, ...ZONES];

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await send("/api/settings/profile", "PUT", p);
    setBusy(false);
    setR(res.ok ? { ok: true, message: "Saved." } : { ok: false, message: res.error ?? "Could not save." });
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <Field label="Name">
          <input className={input} value={p.name} maxLength={120} autoComplete="name" onChange={(e) => setP({ ...p, name: e.target.value })} />
        </Field>
        <Field label="Time zone">
          <select className={input} value={p.timeZone} onChange={(e) => setP({ ...p, timeZone: e.target.value })}>
            {zones.map((z) => (
              <option key={z} value={z}>
                {z.replace("_", " ")}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="micro pb-2">Default language</legend>
        <div className="flex">
          {(["en", "fi"] as const).map((l) => (
            <label
              key={l}
              className={`flex h-11 min-w-24 cursor-pointer items-center justify-center border px-4 font-semibold transition-colors duration-(--duration-quick) first:border-r-0 ${
                p.defaultLanguage === l ? "border-ink bg-ink text-paper" : "border-line text-ink-2 hover:text-ink"
              }`}
            >
              <input type="radio" name="lang" value={l} checked={p.defaultLanguage === l} onChange={() => setP({ ...p, defaultLanguage: l })} className="sr-only" />
              {l === "en" ? "English" : "Suomi"}
            </label>
          ))}
        </div>
      </fieldset>
      {/* onboarding stream */}
      <Field label="What you sell, in one line" hint="Drafts, briefs and the Claude connector use your words. For example: payroll software for recruitment agencies.">
        <input className={input} value={p.sells ?? ""} maxLength={240} onChange={(e) => setP({ ...p, sells: e.target.value })} />
      </Field>
      <Field label="Email signature" hint="Added under drafts. Plain text.">
        <textarea
          className={`${input} h-auto min-h-28 py-2.5 leading-relaxed`}
          value={p.emailSignature}
          maxLength={2000}
          onChange={(e) => setP({ ...p, emailSignature: e.target.value })}
        />
      </Field>
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? "Saving…" : "Save profile"}
        </Button>
        <Status r={r} />
      </div>
    </form>
  );
}

export function M365Actions({ mode, configured, connected }: { mode: "stub" | "graph"; configured: boolean; connected: boolean }) {
  const [r, setR] = useState<Result>(null);
  const [busy, setBusy] = useState(false);
  if (mode === "stub") {
    return <p className="text-small text-ink-3">Turned off. When IT approves, set GTMX_M365_MODE=graph with the app registration details, then connect here.</p>;
  }
  if (!configured) {
    return <p className="text-small text-ink-3">Add GTMX_M365_TENANT_ID and GTMX_M365_CLIENT_ID from IT&rsquo;s app registration, then restart GTMx.</p>;
  }
  async function disconnect() {
    setBusy(true);
    const res = await send("/api/m365/disconnect", "POST");
    setBusy(false);
    if (res.ok) window.location.assign("/settings#m365");
    else setR({ ok: false, message: res.error ?? "Could not disconnect." });
  }
  return (
    <div className="flex flex-wrap items-center gap-4">
      {connected ? (
        <Button type="button" onClick={disconnect} disabled={busy}>
          {busy ? "Disconnecting…" : "Disconnect"}
        </Button>
      ) : (
        <a href="/api/m365/connect" className="inline-flex h-11 items-center justify-center bg-ink px-4 font-semibold text-paper transition-colors duration-(--duration-quick) hover:bg-ink-2">
          Connect Microsoft 365
        </a>
      )}
      <Status r={r} />
    </div>
  );
}

/** Rebuilds the learned style card from sent mail (POST /api/intelligence/style). */
export function StyleCardButton() {
  const router = useRouter();
  const [r, setR] = useState<Result>(null);
  const [busy, setBusy] = useState(false);
  async function rebuild() {
    setBusy(true);
    setR(null);
    const res = await send("/api/intelligence/style", "POST");
    setBusy(false);
    if (!res.ok) return setR({ ok: false, message: res.error ?? "Could not rebuild the style card." });
    const d = res.data as { sampleSize?: number; source?: string; stored?: boolean };
    if (!d.stored) return setR({ ok: false, message: "No voice profile to store it on yet." });
    router.refresh();
    setR({ ok: true, message: `Rebuilt from ${d.sampleSize ?? 0} sent emails${d.source === "model" ? "" : " (offline rules)"}.` });
  }
  return (
    <div className="flex flex-wrap items-center gap-4">
      <Button type="button" onClick={rebuild} disabled={busy}>
        {busy ? "Rebuilding…" : "Rebuild my style card"}
      </Button>
      <Status r={r} />
    </div>
  );
}

export function DataSection({ confirmation }: { confirmation: string }) {
  const [typed, setTyped] = useState("");
  const [r, setR] = useState<Result>(null);
  const [busy, setBusy] = useState(false);

  async function erase(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await send("/api/settings/delete", "POST", { confirm: typed });
    setBusy(false);
    if (res.ok) {
      setTyped("");
      setR({ ok: true, message: "All data deleted. Your passphrase is kept so the workspace stays locked." });
    } else setR({ ok: false, message: res.error ?? "Could not delete." });
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <p className="text-ink-2">One JSON file with every account, contact, note, draft and setting. Passwords and Microsoft tokens are left out.</p>
        <div>
          <a
            href="/api/settings/export"
            download
            className="inline-flex h-11 items-center justify-center border border-ink px-4 font-semibold transition-colors duration-(--duration-quick) hover:bg-ink hover:text-paper"
          >
            Export all my data
          </a>
        </div>
      </div>
      <form onSubmit={erase} className="flex flex-col gap-3 border-t border-rule pt-6">
        <span className="micro">Delete everything</span>
        <p className="text-ink-2">
          Erases accounts, contacts, history, drafts, settings and the Microsoft connection, and signs out other devices. This cannot be undone. Export first if
          you might need it.
        </p>
        <Field label={`Type ${confirmation} to confirm`}>
          <input className={`${input} sm:max-w-sm`} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
        </Field>
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" variant="signal" disabled={busy || typed.trim() !== confirmation}>
            {busy ? "Deleting…" : "Delete all data"}
          </Button>
          <Status r={r} />
        </div>
      </form>
    </div>
  );
}

export function SecuritySection({ hasPassphrase, authOn }: { hasPassphrase: boolean; authOn: boolean }) {
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [r, setR] = useState<Result>(null);
  const [busy, setBusy] = useState(false);

  async function change(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await send("/api/auth/passphrase", "POST", { current: cur || undefined, next });
    setBusy(false);
    if (res.ok) {
      setCur("");
      setNext("");
      setR({ ok: true, message: "Passphrase changed. Other devices were signed out." });
    } else setR({ ok: false, message: res.error ?? "Could not change the passphrase." });
  }

  async function everywhere() {
    const res = await send("/api/auth/signout-all", "POST");
    if (res.ok) window.location.assign("/signin");
  }

  async function signout() {
    await send("/api/auth/signout", "POST");
    window.location.assign("/signin");
  }

  return (
    <div className="flex flex-col gap-8">
      <form onSubmit={change} className="flex flex-col gap-4">
        <span className="micro">{hasPassphrase ? "Change passphrase" : "Set a passphrase"}</span>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          {hasPassphrase && (
            <Field label="Current">
              <input type="password" className={input} autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} />
            </Field>
          )}
          <Field label="New" hint="At least 12 characters.">
            <input type="password" className={input} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Button type="submit" disabled={busy || next.length === 0}>
            {busy ? "Saving…" : hasPassphrase ? "Change passphrase" : "Set passphrase"}
          </Button>
          <Status r={r} />
        </div>
      </form>
      {authOn && (
        <div className="flex flex-wrap gap-3 border-t border-rule pt-6">
          <Button type="button" onClick={signout}>
            Sign out
          </Button>
          <Button type="button" variant="quiet" onClick={everywhere}>
            Sign out everywhere
          </Button>
        </div>
      )}
    </div>
  );
}

/** stream: inbound. Follow-ups: the global "No reply" gap in business days (accounts can override). */
export function FollowUpsForm({ initial }: { initial: number }) {
  const [days, setDays] = useState(initial);
  const [r, setR] = useState<Result>(null);
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await send("/api/settings/followups", "PUT", { noReplyDays: days });
    setBusy(false);
    setR(res.ok ? { ok: true, message: "Saved." } : { ok: false, message: res.error ?? "Could not save." });
  }
  return (
    <form onSubmit={save} className="flex flex-col gap-4">
      <Field label="Remind me after" hint="Working days (Monday to Friday, London) with no reply to your email. An account can set its own.">
        <span className="flex items-center gap-3">
          <input
            className={`${input} w-24 tabular`}
            type="number"
            inputMode="numeric"
            min={1}
            max={30}
            value={days}
            onChange={(e) => setDays(Math.max(1, Math.min(30, Number(e.target.value) || 1)))}
          />
          <span className="text-ink-2">working days</span>
        </span>
      </Field>
      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" disabled={busy}>
          Save follow-ups
        </Button>
        <Status r={r} />
      </div>
    </form>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const OFFICE_JS = "https://appsforoffice.microsoft.com/lib/1/hosted/office.js";
const TOKEN_KEY = "gtmx.addin.token";

type Dossier = {
  known: true;
  match: "contact" | "domain";
  email: string;
  contact: { id: string; name: string; title: string | null; doNotContact: boolean } | null;
  account: { id: string; name: string; status: string; owner: string | null; stage: string | null; nextStep: string | null };
  driver: { name: string; label: string; whyNow: string; date: string | null } | null;
  touches: { channel: string; direction: string; at: string; subject: string | null }[];
  tasks: { title: string; dueAt: string | null }[];
  keyDates: { date: string; reason: string }[];
  links: { open: string; draft: string | null };
};
type Unknown = { known: false; email: string; addUrl: string };
type Result = (Dossier | Unknown) & { alsoOn?: { email: string; accountName: string; contactName: string | null }[] };
type Mail = { sender: string; others: string[] };
type View = { s: "boot" } | { s: "nomail" } | { s: "pair"; error?: string } | { s: "loading" } | { s: "ready"; r: Result } | { s: "error"; message: string };

// ---- Office.js access (typed loosely on purpose: office.js is loaded at run time) ----
type Addr = { emailAddress?: string };
type OfficeLike = {
  onReady: (cb: (info: { host?: unknown }) => void) => Promise<unknown> | void;
  context: { mailbox: { item?: { from?: Addr; sender?: Addr; to?: Addr[]; cc?: Addr[] }; userProfile?: { emailAddress?: string }; addHandlerAsync?: (t: unknown, h: () => void) => void } };
  EventType?: { ItemChanged?: unknown };
};
declare global {
  interface Window {
    Office?: OfficeLike;
  }
}

function readMail(O: OfficeLike): Mail | null {
  const item = O.context.mailbox.item;
  if (!item) return null;
  const me = O.context.mailbox.userProfile?.emailAddress?.toLowerCase();
  const list = (a?: Addr[]) => (Array.isArray(a) ? a.map((x) => x.emailAddress?.trim().toLowerCase() ?? "").filter(Boolean) : []);
  const from = (item.from ?? item.sender)?.emailAddress?.trim().toLowerCase();
  const all = [...(from ? [from] : []), ...list(item.to), ...list(item.cc)].filter((e, i, a) => a.indexOf(e) === i);
  // If the open message is one I sent, the person to look up is the first recipient.
  const people = all.filter((e) => e !== me);
  if (!people.length) return null;
  const sender = from && from !== me ? from : people[0];
  return { sender, others: people.filter((e) => e !== sender) };
}

function mockOffice(email: string): OfficeLike {
  return {
    onReady: (cb) => {
      cb({ host: "Outlook" });
    },
    context: { mailbox: { item: { from: { emailAddress: email }, to: [{ emailAddress: "me@example.test" }], cc: [] }, userProfile: { emailAddress: "me@example.test" } } },
  };
}

function loadOffice(): Promise<OfficeLike> {
  return new Promise((resolve, reject) => {
    if (window.Office?.context) return resolve(window.Office);
    const s = document.createElement("script");
    s.src = OFFICE_JS;
    s.async = true;
    s.onload = () => (window.Office ? resolve(window.Office) : reject(new Error("office.js missing")));
    s.onerror = () => reject(new Error("office.js blocked"));
    document.head.appendChild(s);
  });
}

// ---- formatting ----
const dm = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const dmy = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const fmt = (iso: string, withYear = false) => (withYear ? dmy : dm).format(new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso));
const STAGES: Record<string, string> = { booked: "Meeting booked", held: "Meeting held", opportunity: "Opportunity", proposal: "Proposal", won: "Won", lost: "Lost" };
const STATUS: Record<string, string> = { prospect: "Prospect", engaged: "Engaged", customer: "Customer", paused: "Paused", disqualified: "Disqualified" };
const CHANNEL: Record<string, string> = { email: "Email", linkedin: "LinkedIn", call: "Call", meeting: "Meeting", note: "Note" };

async function api(path: string, token: string | null, init?: RequestInit) {
  return fetch(path, { ...init, headers: { ...(init?.headers ?? {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
}

export function Taskpane({ allowMock }: { allowMock: boolean }) {
  const [view, setView] = useState<View>({ s: "boot" });
  const mail = useRef<Mail | null>(null);
  const officeRef = useRef<OfficeLike | null>(null);
  const [origin, setOrigin] = useState("");

  const lookup = useCallback(async (email: string, others: string[]) => {
    setView({ s: "loading" });
    const token = localStorage.getItem(TOKEN_KEY);
    const qs = new URLSearchParams({ email });
    if (others.length) qs.set("others", others.join(","));
    try {
      const res = await api(`/api/addin/lookup?${qs}`, token);
      if (res.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        return setView({ s: "pair" });
      }
      if (!res.ok) return setView({ s: "error", message: res.status === 429 ? "Too many requests. Try again in a minute." : "GTMx could not look this up." });
      setView({ s: "ready", r: (await res.json()) as Result });
    } catch {
      setView({ s: "error", message: "GTMx is not reachable from here." });
    }
  }, []);

  const start = useCallback(() => {
    const O = officeRef.current;
    const m = O ? readMail(O) : null;
    mail.current = m;
    if (!m) return setView({ s: "nomail" });
    void lookup(m.sender, m.others);
  }, [lookup]);

  useEffect(() => {
    setOrigin(window.location.origin);
    const mock = allowMock ? new URLSearchParams(window.location.search).get("mock") : null;
    let dead = false;
    (mock ? Promise.resolve(mockOffice(mock)) : loadOffice()).then(
      (O) => {
        if (dead) return;
        officeRef.current = O;
        void Promise.resolve(O.onReady(() => {})).then(() => {
          if (dead) return;
          start();
          try {
            // Keep the pane in step when it is pinned and the user opens another message.
            if (O.context.mailbox.addHandlerAsync && O.EventType?.ItemChanged) O.context.mailbox.addHandlerAsync(O.EventType.ItemChanged, start);
          } catch {
            /* older hosts: the pane simply reloads per message */
          }
        });
      },
      () => !dead && setView({ s: "error", message: "Open this pane from Outlook. Office.js could not be loaded." }),
    );
    return () => {
      dead = true;
    };
  }, [allowMock, start]);

  async function pair(code: string) {
    try {
      const res = await api("/api/addin/pair", null, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, label: deviceLabel() }) });
      const data = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
      if (!res.ok || !data.token) return setView({ s: "pair", error: data.error ?? "That code did not work." });
      localStorage.setItem(TOKEN_KEY, data.token);
      start();
    } catch {
      setView({ s: "pair", error: "GTMx is not reachable from here." });
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[28rem] flex-col gap-5 bg-paper px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-8 text-ink [overflow-wrap:anywhere]" aria-live="polite">
      <header className="flex items-center justify-between border-b border-ink pb-3">
        <span className="font-display text-[1.125rem] font-bold tracking-[-0.03em]">GTMx</span>
        <span className="micro">Read only</span>
      </header>
      {view.s === "boot" || view.s === "loading" ? <Loading /> : null}
      {view.s === "nomail" && <Note title="Open an email" text="Select a message and GTMx shows what you know about the sender." />}
      {view.s === "error" && <Note title="Something went wrong" text={view.message} action={<Quiet onClick={start}>Try again</Quiet>} />}
      {view.s === "pair" && <Pair onPair={pair} error={view.error} />}
      {view.s === "ready" && <Card r={view.r} origin={origin} onPick={(e) => void lookup(e, [])} />}
    </main>
  );
}

function deviceLabel() {
  const ua = navigator.userAgent;
  const dev = /iPhone|iPad/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "Outlook";
  return `Outlook on ${dev}`;
}

function Loading() {
  return (
    <div className="flex flex-col gap-3" role="status" aria-label="Loading">
      <div className="h-7 w-2/3 animate-pulse bg-wash" />
      <div className="h-4 w-1/3 animate-pulse bg-wash" />
      <div className="h-24 w-full animate-pulse bg-wash" />
    </div>
  );
}

const linkBtn =
  "flex min-h-11 w-full items-center justify-center px-4 text-body font-semibold transition-colors duration-(--duration-quick)";

function Quiet({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="min-h-11 self-start text-body font-semibold underline underline-offset-4">
      {children}
    </button>
  );
}

function Note({ title, text, action }: { title: string; text: string; action?: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h1 className="font-display text-[1.5rem] leading-tight font-semibold tracking-[-0.03em]">{title}</h1>
      <p className="text-ink-2">{text}</p>
      {action}
    </section>
  );
}

function Pair({ onPair, error }: { onPair: (code: string) => void; error?: string }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        await onPair(code);
        setBusy(false);
      }}
    >
      <Note title="Pair with GTMx" text="Outlook cannot share your GTMx sign-in. In GTMx, open Settings, then Outlook add-in, and generate a pairing code. Enter it once here." />
      <label className="flex flex-col gap-1.5">
        <span className="micro">Pairing code</span>
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="ABCD-EFGH-JKMN"
          className="h-11 w-full border border-line bg-paper px-3 text-[1rem] tracking-[0.08em] text-ink placeholder:text-ink-3 focus:border-ink focus:outline-none"
        />
      </label>
      {error && (
        <p role="alert" className="text-small font-medium text-signal">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy || code.replace(/[^A-Z0-9]/gi, "").length < 12} className={`${linkBtn} bg-ink text-paper hover:bg-ink-2 disabled:opacity-40`}>
        {busy ? "Pairing…" : "Pair this device"}
      </button>
    </form>
  );
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_1fr] gap-3 border-b border-rule py-2.5">
      <dt className="micro pt-0.5">{k}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function Card({ r, origin, onPick }: { r: Result; origin: string; onPick: (email: string) => void }) {
  const abs = (p: string) => `${origin}${p}`;
  if (!r.known) {
    return (
      <div className="flex flex-col gap-5">
        <section className="flex flex-col gap-2">
          <span className="micro">Sender</span>
          <h1 className="font-display text-[1.5rem] leading-tight font-semibold tracking-[-0.03em]">Not in GTMx</h1>
          <p className="text-ink-2">{r.email}</p>
        </section>
        {r.alsoOn && r.alsoOn.length > 0 && (
          <section className="flex flex-col">
            <span className="micro pb-1">Also on this email</span>
            {r.alsoOn.map((p) => (
              <button key={p.email} type="button" onClick={() => onPick(p.email)} className="flex min-h-11 flex-col items-start justify-center border-b border-rule py-2 text-left">
                <span className="font-semibold">{p.contactName ?? p.email}</span>
                <span className="text-small text-ink-2">{p.accountName}</span>
              </button>
            ))}
          </section>
        )}
        <a href={abs(r.addUrl)} target="_blank" rel="noopener noreferrer" className={`${linkBtn} bg-ink text-paper hover:bg-ink-2`}>
          Add to GTMx
        </a>
      </div>
    );
  }
  const { account: a, contact: c } = r;
  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-1.5">
        <span className="micro">{r.match === "contact" ? "Known contact" : "Account matched by domain"}</span>
        <h1 className="font-display text-[1.75rem] leading-[1.1] font-semibold tracking-[-0.03em]">{a.name}</h1>
        <p className="text-ink-2">{c ? `${c.name}${c.title ? `, ${c.title}` : ""}` : r.email}</p>
        {c?.doNotContact && <p className="text-small font-semibold text-signal">Do not contact</p>}
      </section>

      <dl className="border-t border-ink">
        <Row k="Owner">{a.owner ?? "Unassigned"}</Row>
        <Row k="Status">{STATUS[a.status] ?? a.status}</Row>
        <Row k="Stage">{a.stage ? STAGES[a.stage] ?? a.stage : "No opportunity"}</Row>
        {a.nextStep && <Row k="Next step">{a.nextStep}</Row>}
      </dl>

      <section className="flex flex-col gap-1.5 bg-warm p-4">
        <span className="micro">Why now</span>
        {r.driver ? (
          <>
            <p className="font-semibold">{r.driver.name}</p>
            <p className="text-small text-ink-2 tabular">
              {r.driver.label}
              {r.driver.date ? ` · ${fmt(r.driver.date, true)}` : " · ongoing"}
            </p>
          </>
        ) : (
          <p className="text-ink-2">No business driver on this account right now.</p>
        )}
      </section>

      <section className="flex flex-col">
        <span className="micro pb-1">Last touches</span>
        {r.touches.length === 0 ? (
          <p className="py-2 text-ink-2">No contact logged yet.</p>
        ) : (
          <ul>
            {r.touches.map((t, i) => (
              <li key={i} className="flex flex-col border-b border-rule py-2.5">
                <span className="text-small text-ink-3 tabular">
                  {fmt(t.at)} · {CHANNEL[t.channel] ?? t.channel} · {t.direction === "inbound" ? "from them" : t.direction === "outbound" ? "from you" : "internal"}
                </span>
                {t.subject && <span className="line-clamp-2">{t.subject}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {(r.tasks.length > 0 || r.keyDates.length > 0) && (
        <section className="flex flex-col">
          <span className="micro pb-1">Open tasks and key dates</span>
          <ul>
            {r.keyDates.map((k, i) => (
              <li key={`k${i}`} className="flex gap-3 border-b border-rule py-2.5">
                <span className="w-14 shrink-0 text-small text-ink-3 tabular">{fmt(k.date)}</span>
                <span>{k.reason}</span>
              </li>
            ))}
            {r.tasks.map((t, i) => (
              <li key={`t${i}`} className="flex gap-3 border-b border-rule py-2.5">
                <span className="w-14 shrink-0 text-small text-ink-3 tabular">{t.dueAt ? fmt(t.dueAt) : "Open"}</span>
                <span>{t.title}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-col gap-2 pt-1">
        {r.links.draft && (
          <a href={abs(r.links.draft)} target="_blank" rel="noopener noreferrer" className={`${linkBtn} bg-ink text-paper hover:bg-ink-2`}>
            Draft reply in GTMx
          </a>
        )}
        <a href={abs(r.links.open)} target="_blank" rel="noopener noreferrer" className={`${linkBtn} border border-ink hover:bg-ink hover:text-paper`}>
          Open in GTMx
        </a>
      </div>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useDictation } from "../drafts/use-dictation";
import { Icon } from "../ui/icon";
import { LOG_CALL_EVENT, type LogCallDetail } from "./launch";

type Outcome = "connected" | "voicemail" | "no_answer" | "meeting_booked";
type StageKey = "" | "booked" | "held" | "opportunity" | "proposal";
type Parsed = {
  outcome: Outcome;
  summary: string;
  nextStep: string | null;
  keyDate: { date: string; phrase: string } | null;
  meeting: { date: string; time: string | null } | null;
  stage: Exclude<StageKey, ""> | null;
};
type Hit = { kind: string; id: string; title: string; subtitle: string | null };
type ContactOpt = { id: string; fullName: string; title: string | null };

const OUTCOMES: { key: Outcome; label: string }[] = [
  { key: "connected", label: "Connected" },
  { key: "voicemail", label: "Voicemail" },
  { key: "no_answer", label: "No answer" },
  { key: "meeting_booked", label: "Meeting booked" },
];
const STAGES: { key: StageKey; label: string }[] = [
  { key: "", label: "No change" },
  { key: "booked", label: "Booked" },
  { key: "held", label: "Held" },
  { key: "opportunity", label: "Opportunity" },
  { key: "proposal", label: "Proposal" },
];

const field = "h-11 w-full border border-line bg-paper px-3 text-body outline-none focus:border-ink";
const label = "micro text-ink-3";

/**
 * Log call: speak or type what happened, review the proposed note, save.
 * Opens from the phone's floating mic, the account page and Today (see launch.tsx).
 * Saves nothing until "Save call"; never sends anything.
 */
export function LogCallSheet() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"capture" | "review" | "saved">("capture");
  const [account, setAccount] = useState<{ id: string; name: string } | null>(null);
  const [contacts, setContacts] = useState<ContactOpt[]>([]);
  const [contactId, setContactId] = useState("");
  const [lang, setLang] = useState<"en" | "fi">("en");
  const [transcript, setTranscript] = useState("");
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [outcome, setOutcome] = useState<Outcome>("connected");
  const [summary, setSummary] = useState("");
  const [nextStep, setNextStep] = useState("");
  const [keyDate, setKeyDate] = useState("");
  const [keyPhrase, setKeyPhrase] = useState("");
  const [meetDate, setMeetDate] = useState("");
  const [meetTime, setMeetTime] = useState("");
  const [stage, setStage] = useState<StageKey>("");
  const [savedMsg, setSavedMsg] = useState<string[]>([]);
  const panel = useRef<HTMLDivElement>(null);

  const dictation = useDictation(lang, (t) => setTranscript((cur) => (cur ? `${cur} ${t}` : t)));

  const reset = useCallback(() => {
    setStep("capture");
    setTranscript("");
    setQ("");
    setHits([]);
    setError(null);
    setOutcome("connected");
    setSummary("");
    setNextStep("");
    setKeyDate("");
    setKeyPhrase("");
    setMeetDate("");
    setMeetTime("");
    setStage("");
    setContactId("");
    setSavedMsg([]);
  }, []);

  const close = useCallback(() => {
    dictation.stop();
    setOpen(false);
  }, [dictation]);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent<LogCallDetail>).detail ?? {};
      reset();
      setAccount(d.accountId ? { id: d.accountId, name: d.accountName ?? "this account" } : null);
      setContactId(d.contactId ?? "");
      setOpen(true);
    };
    window.addEventListener(LOG_CALL_EVENT, onOpen);
    return () => window.removeEventListener(LOG_CALL_EVENT, onOpen);
  }, [reset]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, close]);

  // Account search (only when no account was passed in).
  useEffect(() => {
    if (!open || account || q.trim().length < 2) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clearing stale results
      setHits([]);
      return;
    }
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/search?q=${encodeURIComponent(q.trim())}&limit=6`, { signal: ctl.signal });
        const j = (await r.json()) as { items: Hit[] };
        setHits(j.items.filter((h) => h.kind === "account"));
      } catch {
        /* aborted */
      }
    }, 200);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q, account, open]);

  // Contacts of the chosen account.
  const accountId = account?.id;
  useEffect(() => {
    if (!open || !accountId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- no account, no contacts
      setContacts([]);
      return;
    }
    let live = true;
    fetch(`/api/accounts/${accountId}`)
      .then((r) => r.json())
      .then((a: { contacts?: (ContactOpt & { status: string })[] }) => live && setContacts((a.contacts ?? []).filter((c) => c.status === "active")))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [accountId, open]);

  async function toReview() {
    if (!account) return setError("Choose the account first.");
    if (!transcript.trim()) return setError("Say or type what happened first.");
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/calls/parse", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ transcript }) });
      if (!r.ok) throw new Error("Could not read the note");
      const p = (await r.json()) as Parsed;
      setOutcome(p.outcome);
      setSummary(p.summary);
      setNextStep(p.nextStep ?? "");
      setKeyDate(p.keyDate?.date ?? "");
      setKeyPhrase(p.keyDate?.phrase ?? "");
      setMeetDate(p.meeting?.date ?? "");
      setMeetTime(p.meeting?.time ?? "");
      setStage(p.stage ?? "");
      setStep("review");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!account) return;
    setBusy(true);
    setError(null);
    const booked = outcome === "meeting_booked";
    try {
      const r = await fetch("/api/calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId: account.id,
          contactId: contactId || null,
          outcome,
          summary,
          nextStep: nextStep || null,
          transcript,
          keyDate: keyDate && !booked ? { date: keyDate, reason: keyPhrase ? `Reconnect (“${keyPhrase}”)` : null } : null,
          meeting: booked && meetDate ? { date: meetDate, time: meetTime || null } : null,
          stage: booked ? null : stage || null,
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Could not save");
      const lines = ["Call logged on the timeline", "Added to account memory"];
      if (j.keyDateId) lines.push("Key date set");
      if (j.taskId) lines.push("Follow-up added to Today");
      if (j.opportunity) lines.push(booked ? "Meeting booked in the pipeline" : "Pipeline updated");
      setSavedMsg(lines);
      setStep("saved");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;
  const booked = outcome === "meeting_booked";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center print:hidden">
      <button type="button" aria-label="Close" onClick={close} className="absolute inset-0 bg-ink/40" tabIndex={-1} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="logcall-title"
        tabIndex={-1}
        className="relative flex max-h-[92dvh] w-full flex-col bg-paper outline-none sm:max-w-xl sm:border sm:border-ink"
      >
        <div className="flex items-center justify-between gap-3 border-b border-ink px-5 py-3">
          <h2 id="logcall-title" className="font-display text-[1.375rem] leading-tight font-semibold tracking-[-0.02em]">
            {step === "capture" ? "Log call" : step === "review" ? "Check the note" : "Saved"}
          </h2>
          <button type="button" onClick={close} className="-mr-3 flex h-11 min-w-11 items-center justify-center px-3 text-small font-semibold text-ink-2 hover:text-ink">
            Close
          </button>
        </div>

        <div className="flex flex-col gap-5 overflow-y-auto px-5 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {step === "capture" && (
            <>
              {account ? (
                <div className="flex items-center justify-between gap-3 border-b border-rule pb-3">
                  <span className="flex min-w-0 flex-col">
                    <span className={label}>Account</span>
                    <span className="truncate font-semibold">{account.name}</span>
                  </span>
                  <button type="button" onClick={() => { setAccount(null); setContactId(""); }} className="h-11 px-2 text-small font-semibold text-ink-2 hover:text-ink">
                    Change
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  <label htmlFor="lc-acc" className={label}>
                    Which account?
                  </label>
                  <input id="lc-acc" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search accounts" autoComplete="off" className={field} />
                  <ul>
                    {hits.map((h) => (
                      <li key={h.id}>
                        <button type="button" onClick={() => { setAccount({ id: h.id, name: h.title }); setQ(""); }} className="flex min-h-11 w-full flex-col justify-center border-b border-rule py-1.5 text-left hover:bg-hover">
                          <span className="font-semibold">{h.title}</span>
                          {h.subtitle && <span className="text-small text-ink-3">{h.subtitle}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {account && contacts.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="lc-contact" className={label}>
                    Who did you speak to?
                  </label>
                  <select id="lc-contact" value={contactId} onChange={(e) => setContactId(e.target.value)} className={field}>
                    <option value="">Not sure / nobody</option>
                    {contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName}
                        {c.title ? `, ${c.title}` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="lc-text" className={label}>
                    What happened?
                  </label>
                  <span role="group" aria-label="Dictation language" className="flex">
                    {(["en", "fi"] as const).map((l) => (
                      <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)} className={`h-11 min-w-11 px-3 text-small font-semibold ${lang === l ? "bg-ink text-paper" : "text-ink-2"}`}>
                        {l.toUpperCase()}
                      </button>
                    ))}
                  </span>
                </div>
                <div className="flex items-stretch gap-3">
                  {dictation.supported && (
                    <button
                      type="button"
                      onClick={() => (dictation.listening ? dictation.stop() : dictation.start())}
                      aria-pressed={dictation.listening}
                      aria-label={dictation.listening ? "Stop listening" : "Start speaking"}
                      className={`flex size-16 shrink-0 items-center justify-center rounded-full transition-transform duration-(--duration-quick) active:scale-95 ${dictation.listening ? "bg-signal text-paper" : "bg-ink text-paper"}`}
                    >
                      <Icon name="mic" size={26} />
                    </button>
                  )}
                  <textarea
                    id="lc-text"
                    value={transcript}
                    onChange={(e) => setTranscript(e.target.value)}
                    rows={5}
                    placeholder={dictation.supported ? "Tap the mic and talk, or type. e.g. “Spoke to Aino, keen on a demo, booked 12 January at 14:00. Will send the Peppol overview.”" : "Type what happened. e.g. “Left a voicemail. Try again after the summer.”"}
                    className="min-h-32 w-full border border-line bg-paper p-3 text-body outline-none focus:border-ink"
                  />
                </div>
                {dictation.listening && <p className="text-small text-ink-3" role="status">Listening. Tap the mic again when you are done.</p>}
              </div>

              {error && <p role="alert" className="text-small font-semibold text-signal">{error}</p>}
              <button type="button" onClick={toReview} disabled={busy} className="h-12 bg-ink font-semibold text-paper transition-transform duration-(--duration-quick) active:scale-[0.99] disabled:opacity-40">
                {busy ? "Reading…" : "Review note"}
              </button>
            </>
          )}

          {step === "review" && (
            <>
              <p className="text-small text-ink-3">Proposed from what you said. Fix anything, then save. {account?.name}</p>
              <fieldset className="flex flex-col gap-1.5">
                <legend className={label}>Outcome</legend>
                <div className="grid grid-cols-2 gap-px bg-line">
                  {OUTCOMES.map((o) => (
                    <button key={o.key} type="button" aria-pressed={outcome === o.key} onClick={() => setOutcome(o.key)} className={`h-11 text-body font-semibold ${outcome === o.key ? "bg-ink text-paper" : "bg-paper text-ink-2"}`}>
                      {o.label}
                    </button>
                  ))}
                </div>
              </fieldset>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="lc-sum" className={label}>Summary</label>
                <textarea id="lc-sum" value={summary} onChange={(e) => setSummary(e.target.value)} rows={3} className="w-full border border-line bg-paper p-3 text-body outline-none focus:border-ink" />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="lc-next" className={label}>Next step</label>
                <input id="lc-next" value={nextStep} onChange={(e) => setNextStep(e.target.value)} placeholder="None" className={field} />
              </div>

              {booked ? (
                <div className="grid grid-cols-[1fr_7.5rem] gap-3">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="lc-md" className={label}>Meeting date</label>
                    <input id="lc-md" type="date" value={meetDate} onChange={(e) => setMeetDate(e.target.value)} className={field} />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="lc-mt" className={label}>Time (UK)</label>
                    <input id="lc-mt" type="time" value={meetTime} onChange={(e) => setMeetTime(e.target.value)} className={field} />
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="lc-kd" className={label}>Come back on{keyPhrase ? ` (“${keyPhrase}”)` : ""}</label>
                  <div className="flex gap-2">
                    <input id="lc-kd" type="date" value={keyDate} onChange={(e) => setKeyDate(e.target.value)} className={field} />
                    {keyDate && (
                      <button type="button" onClick={() => { setKeyDate(""); setKeyPhrase(""); }} className="h-11 shrink-0 px-3 text-small font-semibold text-ink-2 hover:text-ink">
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              )}

              {!booked && (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="lc-stage" className={label}>Pipeline</label>
                  <select id="lc-stage" value={stage} onChange={(e) => setStage(e.target.value as StageKey)} className={field}>
                    {STAGES.map((s) => (
                      <option key={s.key} value={s.key}>{s.label}</option>
                    ))}
                  </select>
                </div>
              )}
              {booked && <p className="text-small text-ink-3">Saving creates an opportunity at Meeting booked.</p>}

              {error && <p role="alert" className="text-small font-semibold text-signal">{error}</p>}
              <div className="grid grid-cols-[auto_1fr] gap-3">
                <button type="button" onClick={() => setStep("capture")} className="h-12 border border-ink px-5 font-semibold">Back</button>
                <button type="button" onClick={save} disabled={busy || !summary.trim()} className="h-12 bg-ink font-semibold text-paper transition-transform duration-(--duration-quick) active:scale-[0.99] disabled:opacity-40">
                  {busy ? "Saving…" : "Save call"}
                </button>
              </div>
            </>
          )}

          {step === "saved" && account && (
            <>
              <ul className="flex flex-col">
                {savedMsg.map((m) => (
                  <li key={m} className="border-b border-rule py-3">{m}</li>
                ))}
              </ul>
              <div className="grid grid-cols-2 gap-3">
                <Link href={`/accounts/${account.id}`} onClick={close} className="flex h-12 items-center justify-center border border-ink font-semibold">Open account</Link>
                <button type="button" onClick={close} className="h-12 bg-ink font-semibold text-paper">Done</button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

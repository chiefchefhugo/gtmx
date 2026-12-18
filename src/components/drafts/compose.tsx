"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { angleLabel, countWords, LINKEDIN_LIMIT, readingTime, type DraftChannel, type DraftLanguage } from "@/server/drafting/constants";
import { IndexLine } from "../shell/page";
import { Button, ButtonLink } from "../ui/button";
import { Hint } from "../ui/hint";
import { ContextPanel } from "./context-panel";
import { prettyDate, SentDialog } from "./sent-dialog";
import { ToolsPanel, type ToolsState } from "./tools-panel";
import type { ComposeContext, DraftDTO, DraftQuality, VersionDTO } from "./types";

type Props = {
  ctx: ComposeContext;
  initial?: { draft: DraftDTO; versions: VersionDTO[]; sentAt: string | null } | null;
  /** /drafts/new: an open draft for the same person already exists. */
  resumeId?: string | null;
  /** stream: inbound. Angle requested by the link (e.g. follow_up from No reply). */
  initialAngle?: string;
  /** stream: inbound. The unanswered email this draft follows up. */
  replyTo?: string;
};

const SIGNOFF = /^(best|kind regards|regards|thanks|cheers|ystävällisin terveisin|terveisin|parhain terveisin)\b/i;
const fmtCache = new Map<string, { sent: Intl.DateTimeFormat; time: Intl.DateTimeFormat }>();
/** Date formats in the seller's own time zone (Settings profile, voice profile fallback). */
function formatsFor(timeZone: string) {
  let f = fmtCache.get(timeZone);
  if (!f) {
    f = {
      sent: new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
      time: new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }),
    };
    fmtCache.set(timeZone, f);
  }
  return f;
}

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const typingIn = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

function basisOf(d: DraftDTO | null, steer: string, slots: string[]): string {
  if (!d) return "";
  return JSON.stringify([d.channel, d.language, d.angle ?? "auto", steer.trim(), slots.join("|")]);
}

/** Inserts meeting times before the sign-off (or at the caret if the body had focus). */
function insertSlots(body: string, labels: string[], lang: DraftLanguage, channel: DraftChannel, caret: number | null): string {
  if (!labels.length) return body;
  const block =
    channel === "linkedin"
      ? `${lang === "fi" ? "Sopisiko" : "Would"} ${labels.slice(0, 2).join(lang === "fi" ? " tai " : " or ")} ${lang === "fi" ? "sinulle?" : "suit you?"}`
      : `${lang === "fi" ? "Sopisiko jokin näistä ajoista?" : "Would one of these times suit you?"}\n${labels.map((l) => `- ${l}`).join("\n")}`;
  if (caret !== null && caret >= 0 && caret <= body.length) {
    const before = body.slice(0, caret).replace(/\s*$/, "");
    const after = body.slice(caret).replace(/^\s*/, "");
    return `${before}${channel === "linkedin" ? " " : "\n\n"}${block}${after ? (channel === "linkedin" ? " " : "\n\n") + after : ""}`;
  }
  const lines = body.split("\n");
  const idx = lines.findIndex((l) => SIGNOFF.test(l.trim()));
  if (idx < 0 || channel === "linkedin") return `${body.replace(/\s*$/, "")}${channel === "linkedin" ? " " : "\n\n"}${block}`;
  return [...lines.slice(0, idx), block, "", ...lines.slice(idx)].join("\n");
}

function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="font-sans text-[11px] font-medium opacity-60 max-lg:hidden">{children}</kbd>;
}

/** Quiet gate line: "Quality: unique · grounded · 112 words". Failing checks get the red square. */
function QualityLine({ q, words, chars, channel, simulated }: { q: DraftQuality | null; words: number; chars: number; channel: string; simulated?: boolean }) {
  const bad = (t: string) => (
    <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
      <span aria-hidden className="size-1.5 bg-signal" />
      {t}
    </span>
  );
  const parts: ReactNode[] = [];
  if (q) {
    parts.push(q.unique ? "unique" : bad(`repeats a sent opening · ${Math.round(q.similarity * 100)}%`));
    parts.push(q.grounded ? "grounded" : bad("no fact in the first two sentences"));
    if (!q.clean) parts.push(bad(`cliché: ${q.cliches.join(", ")}`));
  }
  parts.push(`${words} words`);
  if (channel === "linkedin") parts.push(chars > LINKEDIN_LIMIT ? bad(`${chars} / ${LINKEDIN_LIMIT} characters`) : `${chars} / ${LINKEDIN_LIMIT} characters`);
  else parts.push(readingTime(words));
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-ink-3" aria-live="polite">
      <Hint label="Unique opening, fact up top, no clichés">
        <span className="font-semibold text-ink-2">Quality</span>
      </Hint>
      {parts.map((p, i) => (
        <span key={i} className="inline-flex items-center gap-2">
          {i > 0 && <span aria-hidden>·</span>}
          {p}
        </span>
      ))}
      {q?.retried && <span className="text-[11px]">(second attempt)</span>}
      {simulated && (
        <Hint label="Written offline from your stored facts, not by an AI model">
          <span className="text-[11px] uppercase tracking-wide">Simulated</span>
        </Hint>
      )}
    </p>
  );
}

export function Compose({ ctx, initial, resumeId, initialAngle, replyTo }: Props) {
  const router = useRouter();
  const [draft, setDraft] = useState<DraftDTO | null>(initial?.draft ?? null);
  const [versions, setVersions] = useState<VersionDTO[]>(initial?.versions ?? []);
  const [subject, setSubject] = useState(initial?.draft.subject ?? "");
  const [body, setBody] = useState(initial?.draft.finalText ?? initial?.draft.text ?? "");
  const [quality, setQuality] = useState<DraftQuality | null>(initial?.draft.quality ?? null);
  const [note, setNote] = useState<string | null>(initial?.versions.at(-1)?.noteForSeller ?? null);
  const { sent: sentFmt, time: timeFmt } = formatsFor(ctx.sender.timeZone);
  const defaultLang: DraftLanguage = initial?.draft.language === "fi" ? "fi" : initial?.draft.language === "en" ? "en" : ctx.contact.language === "fi" ? "fi" : ctx.contact.language === "en" ? "en" : ctx.sender.language;
  const [tools, setTools] = useState<ToolsState>({
    channel: (initial?.draft.channel as DraftChannel) ?? "email",
    language: defaultLang,
    angle: initial?.draft.angle ?? initialAngle ?? "auto",
    steer: "",
  });
  const [slots, setSlots] = useState<string[]>([]);
  const [basis, setBasis] = useState(() => basisOf(initial?.draft ?? null, "", []));
  const [generating, setGenerating] = useState(false);
  const [missing, setMissing] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [save, setSave] = useState<"idle" | "saving" | "saved">("idle");
  const [focus, setFocus] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [sentOpen, setSentOpen] = useState(false);
  const [sent, setSent] = useState<{ at: string; followUp: string | null } | null>(initial?.draft.status === "sent" ? { at: initial.sentAt ?? initial.draft.updatedAt, followUp: null } : null);
  const [toast, setToast] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [mac, setMac] = useState(true);

  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | null>(null);
  const started = useRef(false);
  const saveTimer = useRef<number | null>(null);
  const toastTimer = useRef<number | null>(null);

  const channel = (draft?.channel ?? tools.channel) as DraftChannel;
  const words = useMemo(() => countWords(body), [body]);
  const chars = useMemo(() => body.replace(/\s*\[STUB[^\]]*\]\s*$/, "").length, [body]);
  const pending = !!draft && basisOf({ ...draft, channel: tools.channel, language: tools.language, angle: tools.angle } as DraftDTO, tools.steer, slots) !== basis;
  const readOnly = !!sent || !!ctx.blocked;

  // eslint-disable-next-line react-hooks/set-state-in-effect -- platform detection after hydration
  useEffect(() => setMac(isMac()), []);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  // Auto-grow the letter body.
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [body, focus, draft?.id]);

  // ---------- persistence ----------
  const saveNow = useCallback(async () => {
    if (saveTimer.current) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    if (!draft || readOnly) return;
    if (subject === (draft.subject ?? "") && body === draft.text) return;
    setSave("saving");
    const res = await fetch(`/api/drafts/${draft.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ subject, text: body }),
    });
    if (res.ok) {
      const { draft: d } = (await res.json()) as { draft: DraftDTO };
      setDraft(d);
      setQuality(d.quality);
      setSave("saved");
    } else setSave("idle");
  }, [draft, subject, body, readOnly]);

  useEffect(() => {
    if (!draft || readOnly) return;
    if (subject === (draft.subject ?? "") && body === draft.text) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => void saveNow(), 800);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [subject, body, draft, readOnly, saveNow]);

  const generate = useCallback(
    async (override: Partial<ToolsState> = {}) => {
      if (generating || ctx.blocked || sent) return;
      const t = { ...tools, ...override };
      await saveNow();
      setGenerating(true);
      setError(null);
      try {
        const res = await fetch("/api/drafts", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            ...(draft ? { draftId: draft.id } : { contactId: ctx.contact.id }),
            channel: t.channel,
            language: t.language,
            angle: t.angle,
            steer: t.steer.trim() || undefined,
            slots: slots.length ? slots : undefined,
            replyTo,
          }),
        });
        const data = await res.json();
        if (res.status === 422) {
          setMissing(data.missing ?? ["Not enough known about this account"]);
          return;
        }
        if (!res.ok) throw new Error(data.error ?? "Could not write a draft");
        const d = data.draft as DraftDTO;
        setMissing(null);
        setDraft(d);
        setVersions(data.versions);
        setSubject(d.subject ?? "");
        setBody(d.text);
        setQuality(data.quality);
        setNote(data.noteForSeller ?? null);
        const next = { ...t, angle: d.angle ?? t.angle };
        setTools(next);
        setBasis(basisOf(d, next.steer, slots));
        setSave("idle");
        if (!draft) window.history.replaceState(null, "", `/drafts/${d.id}`);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not write a draft");
      } finally {
        setGenerating(false);
      }
    },
    [generating, ctx.blocked, ctx.contact.id, sent, tools, saveNow, draft, slots, replyTo],
  );

  // /drafts/new: write the first draft straight away.
  useEffect(() => {
    if (started.current || initial || ctx.blocked) return;
    started.current = true;
    void generate();
  }, [generate, initial, ctx.blocked]);

  const onTools = (patch: Partial<ToolsState>) => {
    setTools((t) => ({ ...t, ...patch }));
    // A different channel is a different format: rewrite at once.
    if (draft && patch.channel && patch.channel !== tools.channel) {
      setSheet(false);
      void generate(patch);
    }
  };

  async function restore(v: VersionDTO) {
    await saveNow();
    const res = await fetch(`/api/drafts/${draft!.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ restoreVersionId: v.id }) });
    if (!res.ok) return;
    const { draft: d } = (await res.json()) as { draft: DraftDTO };
    setDraft(d);
    setSubject(d.subject ?? "");
    setBody(d.text);
    setQuality(d.quality);
    setNote(v.noteForSeller);
    setTools((t) => ({ ...t, channel: d.channel as DraftChannel, language: d.language === "fi" ? "fi" : "en", angle: d.angle ?? "auto" }));
    setBasis(basisOf(d, tools.steer, slots));
  }

  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(body);
      flash(channel === "email" ? "Body copied. Subject is in the field above." : "Copied");
    } catch {
      flash("Copy failed. Select the text instead.");
    }
  }, [body, channel, flash]);

  const mailto = ctx.contact.email
    ? `mailto:${encodeURIComponent(ctx.contact.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    : null;

  const openOutlook = useCallback(() => {
    if (!mailto) return;
    void saveNow();
    window.location.href = mailto;
    flash("Opened in your mail app. Mark as sent (S) once it has gone.");
  }, [mailto, saveNow, flash]);

  async function toggleReady() {
    if (!draft || readOnly) return;
    await saveNow();
    const res = await fetch(`/api/drafts/${draft.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ready: !draft.readyAt }) });
    if (res.ok) {
      const { draft: d } = (await res.json()) as { draft: DraftDTO };
      setDraft(d);
      flash(d.readyAt ? "Marked ready" : "Back to needs review");
    }
  }

  async function discard() {
    if (!draft) return router.push("/drafts");
    if (!confirmDiscard) {
      setConfirmDiscard(true);
      window.setTimeout(() => setConfirmDiscard(false), 3000);
      return;
    }
    await fetch(`/api/drafts/${draft.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "discarded" }) });
    router.push("/drafts");
  }

  async function confirmSent(followUp: string | null) {
    if (!draft) return;
    const res = await fetch(`/api/drafts/${draft.id}/sent`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ subject, text: body, followUp: followUp ? { date: followUp } : null }),
    });
    if (!res.ok) {
      const e = await res.json().catch(() => ({}));
      flash(e.error ?? "Could not log it");
      return;
    }
    setSentOpen(false);
    setFocus(false);
    setSent({ at: new Date().toISOString(), followUp });
  }

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === "Escape") {
        if (sentOpen) setSentOpen(false);
        else if (sheet) setSheet(false);
        else if (focus) setFocus(false);
        return;
      }
      if (sentOpen || sheet) return;
      if (mod && e.key === "Enter") {
        e.preventDefault();
        void generate();
        return;
      }
      if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveNow();
        return;
      }
      if (mod && e.key === ".") {
        e.preventDefault();
        setFocus((f) => !f);
        return;
      }
      if (mod || e.altKey || typingIn(e.target) || readOnly) return;
      const k = e.key.toLowerCase();
      if (k === "c") void copy();
      else if (k === "o" && channel === "email") openOutlook();
      else if (k === "s" && draft) setSentOpen(true);
      else if (k === "f") setFocus((f) => !f);
      else if (k === "r") void toggleReady();
      else if (k === "e") bodyRef.current?.focus();
      else if (k === "1" || k === "2" || k === "3") onTools({ channel: (["email", "linkedin", "call"] as const)[Number(k) - 1] });
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const cmd = mac ? "⌘" : "Ctrl ";
  const toolsPanel = (
    <ToolsPanel
      state={tools}
      onChange={onTools}
      onRegenerate={() => {
        setSheet(false);
        void generate();
      }}
      generating={generating}
      pending={pending}
      ctx={ctx}
      slots={slots}
      onSlots={setSlots}
      onInsertSlots={(labels) => {
        setBody((b) => insertSlots(b, labels, tools.language, channel, caret.current));
        setSheet(false);
        flash("Times inserted");
      }}
      disabled={readOnly}
    />
  );

  const edge = `transition-opacity duration-(--duration-base) ease-(--ease-out) ${focus ? "hidden" : ""}`;
  const channelWord = channel === "linkedin" ? "LinkedIn note" : channel === "call" ? "Call script" : "Email";

  return (
    <main
      data-compose
      className={focus ? "fixed inset-0 z-40 animate-[gtmx-fade_220ms_ease-out] overflow-y-auto bg-warm" : "min-h-[calc(100dvh-var(--spacing-topbar))] bg-warm"}
    >
      <div className={`mx-auto w-full px-4 pb-44 sm:px-8 lg:px-10 lg:pb-16 ${focus ? "max-w-[52rem] pt-10 lg:pt-16" : "max-w-[90rem] pt-5 lg:pt-8"}`}>
        {!focus && <IndexLine index={3} section="Drafts · Letter" meta={`${ctx.contact.fullName} · ${ctx.account.name}`} />}

        <div className={`mt-6 grid gap-8 lg:mt-8 ${focus ? "" : "lg:grid-cols-[15rem_minmax(0,1fr)_16rem] xl:grid-cols-[17rem_minmax(0,46rem)_18rem] xl:justify-between"}`}>
          {/* Left edge: context */}
          <aside className={`${edge} max-lg:hidden`}>
            <div className="sticky top-24 flex flex-col gap-6">
              <Link href="/drafts" className="micro self-start hover:text-ink">
                ← Drafts
              </Link>
              <ContextPanel ctx={ctx} />
            </div>
          </aside>

          {/* Centre: the letter */}
          <div className="flex min-w-0 flex-col gap-4">
            {!focus && (
              <details className="group border-t border-ink lg:hidden">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">
                      {ctx.contact.fullName} <span className="font-normal text-ink-3">· {ctx.contact.title}</span>
                    </span>
                    <span className="block truncate text-small text-ink-3">
                      {ctx.account.name}
                      {ctx.drivers[0] && ` · ${ctx.drivers[0].name}${ctx.drivers[0].date ? ` ${prettyDate(ctx.drivers[0].date)}` : ""}`}
                    </span>
                  </span>
                  <span className="micro shrink-0 transition-transform duration-(--duration-quick) group-open:rotate-180">▾</span>
                </summary>
                <div className="pt-3 pb-6">
                  <ContextPanel ctx={ctx} />
                </div>
              </details>
            )}

            {resumeId && !draft && (
              <p className="text-small text-ink-2">
                You already have a draft to {ctx.contact.firstName ?? ctx.contact.fullName} in progress.{" "}
                <Link href={`/drafts/${resumeId}`} className="font-semibold underline underline-offset-4">
                  Open it
                </Link>
              </p>
            )}

            {/* Versions strip */}
            <div className="flex min-h-9 items-center justify-between gap-4">
              <div className="flex items-center gap-1.5 overflow-x-auto">
                {versions.length > 0 && <span className="micro mr-1.5">Versions</span>}
                {versions.map((v) => {
                  const active = draft && v.text === draft.text && (v.subject ?? "") === (draft.subject ?? "");
                  return (
                    <Hint key={v.id} label={v.kind === "edited" ? `Your edit · ${timeFmt.format(new Date(v.createdAt))}` : `${angleLabel(v.angle)} · ${v.channel} · ${timeFmt.format(new Date(v.createdAt))}`} side="bottom">
                      <button
                        type="button"
                        onClick={() => !readOnly && restore(v)}
                        aria-current={active ? "true" : undefined}
                        aria-label={`Version ${v.n}`}
                        className={`h-9 min-w-9 px-2 text-small font-semibold tabular transition-colors duration-(--duration-quick) ${active ? "bg-ink text-paper" : "border border-rule bg-paper text-ink-2 hover:border-ink hover:text-ink"}`}
                      >
                        {v.n}
                        {v.kind === "edited" && <span className="font-normal">′</span>}
                      </button>
                    </Hint>
                  );
                })}
              </div>
              <span className="micro shrink-0">
                {generating ? "Writing…" : save === "saving" ? "Saving…" : save === "saved" ? "Saved" : draft?.readyAt ? "Ready" : ""}
              </span>
            </div>

            {/* The sheet of paper */}
            <article className={`relative border border-rule bg-paper px-5 py-7 sm:px-12 sm:py-12 xl:px-16 xl:py-14 ${focus ? "lg:px-20 lg:py-16" : ""}`} aria-busy={generating}>
              <header className="flex items-baseline justify-between gap-4 pb-5 text-small text-ink-3">
                <span className="min-w-0 truncate">
                  To <span className="font-semibold text-ink">{ctx.contact.fullName}</span>
                  {channel === "email" && ctx.contact.email && <span className="max-sm:hidden"> &lt;{ctx.contact.email}&gt;</span>}
                </span>
                <span className="micro shrink-0">
                  {channelWord} · {tools.language.toUpperCase()}
                </span>
              </header>

              {ctx.blocked ? (
                <p className="py-16 text-center font-display text-[1.5rem] font-semibold tracking-[-0.02em]">{ctx.blocked}</p>
              ) : missing ? (
                <div className="flex flex-col gap-4 py-10">
                  <h2 className="font-display text-[1.75rem] leading-tight font-semibold tracking-[-0.025em]">Not enough to write from yet.</h2>
                  <ul className="flex flex-col gap-1 text-ink-2">
                    {missing.map((m) => (
                      <li key={m} className="flex items-baseline gap-2">
                        <span aria-hidden className="size-1.5 shrink-0 translate-y-[-2px] bg-ink" />
                        {m}
                      </li>
                    ))}
                  </ul>
                  <p className="text-small text-ink-3">GTMx only writes from facts it can cite. Add a fact or a note on the account, then try again.</p>
                  <div className="flex flex-wrap gap-3">
                    <ButtonLink href={`/accounts/${ctx.account.id}`} variant="secondary">
                      Open the dossier
                    </ButtonLink>
                    <Button variant="quiet" onClick={() => void generate()}>
                      Try again
                    </Button>
                  </div>
                </div>
              ) : !draft ? (
                <div className="flex flex-col gap-4 py-4" aria-label="Writing the first draft">
                  <div className="h-7 w-2/3 animate-pulse bg-wash" />
                  {[92, 100, 84, 96, 60, 0, 88, 70].map((w, i) => (
                    <div key={i} className="h-3.5 animate-pulse bg-wash" style={{ width: `${w}%`, animationDelay: `${i * 60}ms`, opacity: w ? undefined : 0 }} />
                  ))}
                  <span className="micro pt-2">{error ?? `Writing from ${ctx.facts.length + ctx.drivers.length} facts…`}</span>
                  {error && (
                    <Button variant="secondary" className="self-start" onClick={() => void generate()}>
                      Try again
                    </Button>
                  )}
                </div>
              ) : (
                <div className={`transition-opacity duration-(--duration-base) ${generating ? "opacity-35" : "opacity-100"}`}>
                  {channel === "email" && (
                    <textarea
                      value={subject}
                      rows={1}
                      onChange={(e) => setSubject(e.target.value.replace(/\n/g, " "))}
                      onKeyDown={(e) => e.key === "Enter" && !e.metaKey && !e.ctrlKey && e.preventDefault()}
                      readOnly={readOnly}
                      aria-label="Subject"
                      placeholder="Subject"
                      className="block w-full resize-none [field-sizing:content] border-b border-rule bg-transparent pb-4 font-display text-[1.375rem] leading-tight font-semibold tracking-[-0.02em] outline-none placeholder:text-ink-3 focus:border-ink sm:text-[1.625rem]"
                    />
                  )}
                  <textarea
                    ref={bodyRef}
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    onSelect={(e) => (caret.current = e.currentTarget.selectionStart)}
                    onBlur={(e) => (caret.current = e.currentTarget.selectionStart)}
                    readOnly={readOnly}
                    aria-label="Message"
                    spellCheck
                    lang={tools.language}
                    className={`mt-6 block w-full ${channel === "linkedin" ? "min-h-[7rem]" : "min-h-[18rem]"} resize-none overflow-hidden bg-transparent text-[1rem] leading-[1.7] text-ink outline-none sm:text-[1.0625rem]`}
                  />
                </div>
              )}

              {draft && !ctx.blocked && (
                <footer className="mt-8 flex flex-col gap-1 border-t border-rule pt-4">
                  <QualityLine q={quality} words={words} chars={chars} channel={channel} simulated={draft?.model === "simulated" || /\[STUB[^\]]*\]/.test(body)} />
                  {note && <p className="text-[11px] text-ink-3">{note}</p>}
                </footer>
              )}
            </article>

            {/* Actions */}
            {sent ? (
              <div className="flex flex-col gap-4 bg-ink p-6 text-paper sm:flex-row sm:items-center sm:justify-between sm:p-8">
                <div className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold tracking-[0.14em] text-paper/70 uppercase">Sent · logged</span>
                  <span className="font-display text-[1.5rem] leading-tight font-semibold tracking-[-0.02em]">
                    {sent.followUp ? `Follow-up on ${prettyDate(sent.followUp)}.` : `Logged ${sentFmt.format(new Date(sent.at))}.`}
                  </span>
                  <span className="text-small text-paper/70">On the timeline, and this opening is now off-limits for future drafts.</span>
                </div>
                <div className="flex gap-3">
                  <Link href="/drafts" className="inline-flex h-11 items-center px-4 font-semibold text-paper/80 hover:text-paper">
                    All drafts
                  </Link>
                  <Link href="/drafts/new" className="inline-flex h-11 items-center bg-paper px-4 font-semibold text-ink hover:bg-wash">
                    Write the next one →
                  </Link>
                </div>
              </div>
            ) : (
              draft &&
              !ctx.blocked && (
                <div className="flex flex-wrap items-center gap-2">
                  {channel === "email" && mailto && (
                    <Hint label="Opens a new message · O">
                      <Button variant="primary" onClick={openOutlook}>
                        Open in Outlook <Kbd>O</Kbd>
                      </Button>
                    </Hint>
                  )}
                  {channel === "linkedin" && ctx.contact.linkedinUrl && (
                    <a href={ctx.contact.linkedinUrl} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center bg-ink px-4 font-semibold text-paper hover:bg-ink-2">
                      Open LinkedIn profile ↗
                    </a>
                  )}
                  {channel === "call" && ctx.contact.phone && (
                    <a href={`tel:${ctx.contact.phone}`} className="inline-flex h-11 items-center bg-ink px-4 font-semibold text-paper hover:bg-ink-2">
                      Call {ctx.contact.phone}
                    </a>
                  )}
                  <Hint label="Copy the message · C">
                    <Button variant={channel === "email" && mailto ? "secondary" : channel === "linkedin" && !ctx.contact.linkedinUrl ? "primary" : "secondary"} onClick={copy}>
                      Copy <Kbd>C</Kbd>
                    </Button>
                  </Hint>
                  <Hint label="You sent it; log it · S">
                    <Button variant="secondary" onClick={() => setSentOpen(true)}>
                      {channel === "call" ? "Log call" : "Mark as sent"} <Kbd>S</Kbd>
                    </Button>
                  </Hint>
                  <Hint label="Approve for later · R">
                    <Button variant="quiet" onClick={toggleReady} aria-pressed={!!draft.readyAt}>
                      {draft.readyAt ? "Ready ✓" : "Mark ready"} <Kbd>R</Kbd>
                    </Button>
                  </Hint>
                  <span className="flex-1" />
                  <Hint label={`Focus mode · F or ${cmd}.`}>
                    <Button variant="quiet" onClick={() => setFocus((f) => !f)} aria-pressed={focus} className="max-sm:hidden">
                      {focus ? "Exit focus" : "Focus"} <Kbd>F</Kbd>
                    </Button>
                  </Hint>
                  <Button variant="quiet" onClick={discard} className={confirmDiscard ? "text-ink" : "text-ink-3"}>
                    {confirmDiscard ? "Discard? Click again" : "Discard"}
                  </Button>
                </div>
              )
            )}

            {!sent && draft && (
              <p className="text-[11px] text-ink-3 max-lg:hidden">
                {cmd}↵ regenerate · {cmd}S save · E edit · 1 2 3 channel · F focus · Esc leave focus
              </p>
            )}
          </div>

          {/* Right edge: tools */}
          <aside className={`${edge} max-lg:hidden`} aria-label="Drafting tools">
            {!readOnly && <div className="sticky top-24">{toolsPanel}</div>}
          </aside>
        </div>
      </div>

      {/* Phone: action bar and tools sheet */}
      {!readOnly && (
        <div
          className={`fixed inset-x-0 z-20 grid grid-cols-3 gap-2 border-t border-rule bg-paper py-2 px-4 lg:hidden ${
            focus ? "bottom-0 pb-[calc(0.5rem+env(safe-area-inset-bottom))]" : "bottom-[calc(var(--spacing-tabbar)+env(safe-area-inset-bottom))]"
          }`}
        >
          <Button variant="secondary" className="px-2" onClick={() => setSheet(true)}>
            Tools{pending ? " ·" : ""}
          </Button>
          <Button variant="secondary" className="px-2" onClick={() => void generate()} disabled={generating || !!missing}>
            {generating ? "Writing" : "Rewrite"}
          </Button>
          <Button variant="primary" className="px-2" onClick={copy} disabled={!draft}>
            Copy
          </Button>
        </div>
      )}
      <div aria-hidden={!sheet} inert={!sheet} className={`fixed inset-0 z-[55] lg:hidden ${sheet ? "" : "pointer-events-none"}`}>
        <button type="button" tabIndex={-1} aria-label="Close tools" onClick={() => setSheet(false)} className={`absolute inset-0 bg-ink/25 transition-opacity duration-(--duration-base) ${sheet ? "opacity-100" : "opacity-0"}`} />
        <div
          role="dialog"
          aria-label="Drafting tools"
          className={`absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto border-t border-ink bg-paper px-5 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))] transition-transform duration-(--duration-base) ease-(--ease-out) ${sheet ? "translate-y-0" : "translate-y-full"}`}
        >
          <div className="mx-auto mb-3 h-1 w-10 bg-line" aria-hidden />
          <div className="flex items-center justify-between pb-4">
            <span className="font-display text-[1.375rem] font-semibold tracking-[-0.02em]">Tools</span>
            <Button variant="quiet" onClick={() => setSheet(false)}>
              Done
            </Button>
          </div>
          {sheet && toolsPanel}
        </div>
      </div>

      <SentDialog defaultDays={ctx.sender.followUpDays} open={sentOpen} who={ctx.contact.firstName ?? ctx.contact.fullName} channel={channel} onClose={() => setSentOpen(false)} onConfirm={confirmSent} />

      <div
        role="status"
        className={`pointer-events-none fixed left-1/2 z-[70] -translate-x-1/2 bg-ink px-4 py-2.5 text-small font-medium text-paper transition-[opacity,transform] duration-(--duration-base) ease-(--ease-out) max-lg:bottom-[calc(var(--spacing-tabbar)+env(safe-area-inset-bottom)+4.5rem)] lg:bottom-8 ${
          toast ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0"
        }`}
      >
        {toast}
      </div>
    </main>
  );
}

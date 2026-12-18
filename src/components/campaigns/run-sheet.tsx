"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { countryLabel, EXCLUSION_LABELS, isOverridable, progressLine, STATUS_LABELS, type CampaignStatus, type ExclusionCode, type ItemState, type Progress } from "@/server/campaigns/constants";
import { angleLabel, countWords, readingTime } from "@/server/drafting/constants";
import { prettyDate, SentDialog } from "../drafts/sent-dialog";
import type { DraftDTO } from "../drafts/types";
import { IndexLine } from "../shell/page";
import { Button } from "../ui/button";
import { Hint } from "../ui/hint";
import { CampaignResults } from "./results";
import type { RunItemDTO, SheetDTO } from "./types";

type Loaded = { draft: DraftDTO | null; note: string | null; missing?: string[] };

const pendingState = (s: ItemState) => s === "queued" || s === "drafted";
const typingIn = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="font-sans text-[11px] font-medium opacity-60 max-lg:hidden">{children}</kbd>;
}

const STATE_MARK: Record<ItemState, { glyph: string; label: string }> = {
  queued: { glyph: "", label: "To write" },
  drafted: { glyph: "•", label: "Drafted" },
  sent: { glyph: "✓", label: "Sent" },
  skipped: { glyph: "–", label: "Skipped" },
};

/** Queue in order, J/K neighbours and the next row still to do. */
function order(items: RunItemDTO[]) {
  return items.filter((i) => i.included).sort((a, b) => a.position - b.position);
}
function nextTodo(items: RunItemDTO[], fromId: string | null): RunItemDTO | null {
  const q = order(items);
  const i = q.findIndex((r) => r.id === fromId);
  for (let k = 1; k <= q.length; k++) {
    const r = q[(i + k + q.length) % q.length];
    if (r && r.id !== fromId && pendingState(r.state)) return r;
  }
  return null;
}

/**
 * The run sheet: a queue on the left, the letter on the right (on a phone, one then the other).
 * Opening a row writes its draft then, one at a time, through the normal drafting pipeline and
 * quality gate, with the campaign's angle and steer and a variety check against the rest.
 */
export function RunSheet({ initial }: { initial: SheetDTO }) {
  const [items, setItems] = useState(initial.items);
  const [progress, setProgress] = useState<Progress>(initial.progress);
  const [status, setStatus] = useState<CampaignStatus>(initial.campaign.status);
  const [view, setView] = useState<"run" | "results">("run");
  const [results, setResults] = useState(initial.results);
  const [selected, setSelected] = useState<string | null>(() => {
    const q = order(initial.items);
    return (q.find((r) => r.state === "drafted") ?? q.find((r) => pendingState(r.state)) ?? q[0])?.id ?? null;
  });
  const [phoneLetter, setPhoneLetter] = useState(false);
  const [loaded, setLoaded] = useState<Record<string, Loaded>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sentOpen, setSentOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [showOut, setShowOut] = useState(false);
  const toastTimer = useRef<number | null>(null);
  const saveTimer = useRef<number | null>(null);
  const requested = useRef(new Set<string>());
  const queueRef = useRef<HTMLOListElement>(null);

  const campaignId = initial.campaign.id;
  const queue = useMemo(() => order(items), [items]);
  const leftOut = useMemo(() => items.filter((i) => !i.included), [items]);
  const item = items.find((i) => i.id === selected) ?? null;
  const current = item ? loaded[item.id] : undefined;
  const draft = current?.draft ?? null;
  const readOnly = !item || item.state === "sent" || item.state === "skipped" || !draft;
  const words = useMemo(() => countWords(body), [body]);

  const flash = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const applyRow = useCallback((row: RunItemDTO, p?: Progress) => {
    setItems((xs) => xs.map((x) => (x.id === row.id ? row : x)));
    if (p) setProgress(p);
  }, []);

  const post = useCallback(
    async (itemId: string, action: "open" | "rewrite" | "skip" | "restore" | "include" | "exclude") => {
      const res = await fetch(`/api/campaigns/${campaignId}/items/${itemId}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
      const data = await res.json().catch(() => ({}));
      if (res.status === 422) {
        applyRow(data.item, data.progress);
        setLoaded((l) => ({ ...l, [itemId]: { draft: null, note: null, missing: data.missing ?? [] } }));
        return null;
      }
      if (!res.ok) throw new Error(data.error ?? "Something went wrong");
      applyRow(data.item, data.progress);
      if (action === "open" || action === "rewrite" || data.draft) setLoaded((l) => ({ ...l, [itemId]: { draft: data.draft ?? null, note: data.noteForSeller ?? null } }));
      return data as { item: RunItemDTO; draft: DraftDTO | null };
    },
    [campaignId, applyRow],
  );

  // Open the selected row: lazily, once, after the selection settles (J held down writes nothing).
  useEffect(() => {
    if (!item || !item.included || loaded[item.id] || requested.current.has(item.id)) return;
    const needsWriting = item.state === "queued" || (item.state === "drafted" && !item.draftId);
    if (needsWriting && status !== "active") return;
    if (!needsWriting && !item.draftId) return;
    const id = item.id;
    const t = window.setTimeout(async () => {
      requested.current.add(id);
      setBusy(id);
      setError(null);
      try {
        await post(id, "open");
      } catch (e) {
        requested.current.delete(id);
        setError(e instanceof Error ? e.message : "Could not write the draft");
      } finally {
        setBusy((b) => (b === id ? null : b));
      }
    }, needsWriting ? 280 : 60);
    return () => window.clearTimeout(t);
  }, [item, loaded, status, post]);

  // The letter fields follow the selected row's draft.
  const draftKey = draft ? `${draft.id}:${draft.updatedAt}` : "";
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the editor when another draft loads
    setSubject(draft?.subject ?? "");
    setBody(draft ? (draft.finalText ?? draft.text) : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  // Keep the selected row in view in the queue.
  useEffect(() => {
    queueRef.current?.querySelector(`[data-id="${selected}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const saveNow = useCallback(async () => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = null;
    if (!draft || !item || readOnly) return;
    if (subject === (draft.subject ?? "") && body === draft.text) return;
    const res = await fetch(`/api/drafts/${draft.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ subject, text: body }) });
    if (res.ok) {
      const { draft: d } = (await res.json()) as { draft: DraftDTO };
      setLoaded((l) => ({ ...l, [item.id]: { ...l[item.id], draft: d } }));
    }
  }, [draft, item, readOnly, subject, body]);

  useEffect(() => {
    if (!draft || readOnly) return;
    if (subject === (draft.subject ?? "") && body === draft.text) return;
    saveTimer.current = window.setTimeout(() => void saveNow(), 900);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [subject, body, draft, readOnly, saveNow]);

  const select = useCallback((id: string | null, phone = false) => {
    setSelected(id);
    setError(null);
    if (phone) setPhoneLetter(true);
  }, []);

  const stepBy = useCallback(
    (dir: 1 | -1) => {
      if (!queue.length) return;
      const i = queue.findIndex((r) => r.id === selected);
      const next = queue[Math.min(queue.length - 1, Math.max(0, (i < 0 ? 0 : i) + (i < 0 ? 0 : dir)))];
      select(next.id);
    },
    [queue, selected, select],
  );

  async function rewrite() {
    if (!item || item.state !== "drafted" || busy || status !== "active") {
      if (status !== "active") flash(status === "paused" ? "Paused. Resume to rewrite." : "This campaign is done.");
      return;
    }
    await saveNow();
    setBusy(item.id);
    try {
      await post(item.id, "rewrite");
      flash("Rewritten");
    } catch (e) {
      flash(e instanceof Error ? e.message : "Could not rewrite");
    } finally {
      setBusy(null);
    }
  }

  async function skipOrRestore() {
    if (!item || !item.included || item.state === "sent" || status === "done") return;
    const restoring = item.state === "skipped";
    try {
      await post(item.id, restoring ? "restore" : "skip");
      if (restoring) {
        requested.current.delete(item.id);
        setLoaded((l) => {
          const n = { ...l };
          delete n[item.id];
          return n;
        });
        flash("Back in the queue");
      } else {
        const next = nextTodo(items, item.id);
        flash(next ? `Skipped. Next: ${next.accountName}` : "Skipped. That was the last one.");
        if (next) select(next.id);
      }
    } catch (e) {
      flash(e instanceof Error ? e.message : "Could not do that");
    }
  }

  async function include(row: RunItemDTO, on: boolean) {
    try {
      await post(row.id, on ? "include" : "exclude");
      flash(on ? `${row.accountName} is in the queue` : `${row.accountName} left out`);
    } catch (e) {
      flash(e instanceof Error ? e.message : "Could not change the queue");
    }
  }

  const copy = useCallback(async () => {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(body);
      flash("Body copied. The subject is above it.");
    } catch {
      flash("Copy failed. Select the text instead.");
    }
  }, [draft, body, flash]);

  const mailto = item?.contactEmail && draft ? `mailto:${encodeURIComponent(item.contactEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : null;
  const openOutlook = useCallback(() => {
    if (!mailto) return;
    void saveNow();
    window.location.href = mailto;
    flash("Opened in your mail app. Press S once it has gone.");
  }, [mailto, saveNow, flash]);

  async function confirmSent(followUp: string | null) {
    if (!item) return;
    const res = await fetch(`/api/campaigns/${campaignId}/items/${item.id}/sent`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ subject, text: body, followUp: followUp ? { date: followUp } : null }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      flash(data.error ?? "Could not log it");
      return;
    }
    applyRow(data.item, data.progress);
    setLoaded((l) => ({ ...l, [item.id]: { ...l[item.id], draft: data.draft } }));
    setResults((r) => ({ ...r, sent: r.sent + 1 }));
    setSentOpen(false);
    const next = nextTodo(items, item.id);
    flash(next ? `Logged${followUp ? `, follow-up ${prettyDate(followUp)}` : ""}. Next: ${next.accountName}` : "Logged. That was the last one.");
    if (next) select(next.id);
  }

  async function setCampaignStatus(s: "active" | "paused" | "done") {
    const res = await fetch(`/api/campaigns/${campaignId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: s }) });
    if (!res.ok) return flash("Could not change the campaign");
    setStatus(s);
    flash(s === "paused" ? "Paused. Nothing new is written until you resume." : s === "done" ? "Marked done" : "Running again");
  }

  async function refreshResults() {
    const res = await fetch(`/api/campaigns/${campaignId}`, { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as SheetDTO;
    setResults(data.results);
    setProgress(data.progress);
  }

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (sentOpen) setSentOpen(false);
        else if (phoneLetter) setPhoneLetter(false);
        return;
      }
      if (sentOpen || view !== "run" || e.metaKey || e.ctrlKey || e.altKey || typingIn(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === "j" || e.key === "ArrowDown") stepBy(1);
      else if (k === "k" || e.key === "ArrowUp") stepBy(-1);
      else if (k === "r") void rewrite();
      else if (k === "c") void copy();
      else if (k === "o") openOutlook();
      else if (k === "s" && item?.state === "drafted" && draft) setSentOpen(true);
      else if (k === "x") void skipOrRestore();
      else if (k === "e" && !readOnly) document.getElementById("letter-body")?.focus();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const total = Math.max(1, progress.total);
  const writing = !!item && busy === item.id;
  const variety = item?.variety;
  const quality = draft?.quality ?? null;

  // ---------- pieces ----------
  const header = (
    <header className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="flex min-w-0 flex-col gap-2">
          <span className="micro">
            {/* polish stream: the driver's name is left out when the title already says it. */}
            {initial.driver
              ? [initial.driver.name !== initial.campaign.name ? initial.driver.name : null, initial.driver.date ? prettyDate(initial.driver.date) : null].filter(Boolean).join(" · ") || "Driver"
              : "Custom audience"}{" "}
            · {STATUS_LABELS[status]}
            {initial.campaign.angle && ` · ${angleLabel(initial.campaign.angle)}`}
          </span>
          <h1 className="font-display text-[2.25rem] leading-[0.95] font-semibold tracking-[-0.035em] sm:text-[3.5rem]">{initial.campaign.name}</h1>
        </div>
        <div className="flex items-end gap-4">
          <span className="font-display text-[3.5rem] leading-[0.8] font-semibold tracking-[-0.05em] tabular sm:text-[5rem]" aria-hidden>
            {progress.sent}
            <span className="text-ink-3">/{progress.total}</span>
          </span>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <div aria-hidden className="flex h-1.5 w-full bg-wash">
          <span className="h-full bg-ink transition-[width] duration-300 ease-(--ease-out)" style={{ width: `${(progress.sent / total) * 100}%` }} />
          <span className="h-full bg-bar-3 transition-[width] duration-300 ease-(--ease-out)" style={{ width: `${(progress.skipped / total) * 100}%` }} />
          <span className="h-full bg-bar-4 transition-[width] duration-300 ease-(--ease-out)" style={{ width: `${(progress.drafted / total) * 100}%` }} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <p className="text-small font-semibold tabular" aria-live="polite" data-testid="progress">
            {progressLine(progress)}
            <span className="font-normal text-ink-3">
              {progress.skipped ? ` · ${progress.skipped} skipped` : ""}
              {progress.queued + progress.drafted ? ` · ${progress.queued + progress.drafted} to go` : ""}
            </span>
          </p>
          <div className="flex flex-wrap items-center gap-1">
            <div role="tablist" aria-label="View" className="mr-2 flex border border-ink">
              {(["run", "results"] as const).map((v) => (
                <button
                  key={v}
                  role="tab"
                  type="button"
                  aria-selected={view === v}
                  onClick={() => {
                    setView(v);
                    if (v === "results") void refreshResults();
                  }}
                  className={`h-11 px-4 text-small font-semibold transition-colors duration-(--duration-quick) ${view === v ? "bg-ink text-paper" : "text-ink-2 hover:bg-wash"}`}
                >
                  {v === "run" ? "Run sheet" : "Results"}
                </button>
              ))}
            </div>
            {status === "active" && (
              <Button variant="quiet" onClick={() => setCampaignStatus("paused")}>
                Pause
              </Button>
            )}
            {status !== "active" && (
              <Button variant="quiet" onClick={() => setCampaignStatus("active")}>
                Resume
              </Button>
            )}
            {status !== "done" && (
              <Button variant="quiet" onClick={() => setCampaignStatus("done")}>
                Done
              </Button>
            )}
          </div>
        </div>
      </div>
    </header>
  );

  const queueList = (
    <nav aria-label="Queue" className="flex min-w-0 flex-col">
      <div className="flex items-baseline justify-between border-b border-ink pb-2.5">
        <span className="micro">Queue · {queue.length}</span>
        <span className="text-[11px] text-ink-3 max-lg:hidden">J K to move</span>
      </div>
      <ol ref={queueRef} className="lg:max-h-[calc(100dvh-22rem)] lg:overflow-y-auto">
        {queue.map((r) => {
          const on = r.id === selected;
          const mark = STATE_MARK[r.state];
          return (
            <li key={r.id} data-id={r.id} className="border-b border-rule">
              <button
                type="button"
                onClick={() => select(r.id, true)}
                aria-current={on ? "true" : undefined}
                className={`relative grid min-h-11 w-full grid-cols-[2rem_minmax(0,1fr)_1.25rem] items-start gap-2 py-3 pr-2 pl-3 text-left transition-colors duration-(--duration-quick) hover:bg-hover ${on ? "lg:bg-wash" : ""}`}
              >
                {on && <span aria-hidden className="absolute top-3 bottom-3 left-0 w-0.5 bg-signal max-lg:hidden" />}
                <span className="pt-0.5 text-[11px] text-ink-3 tabular">{String(r.position).padStart(2, "0")}</span>
                <span className={`flex min-w-0 flex-col gap-0.5 ${r.state === "sent" || r.state === "skipped" ? "text-ink-3" : ""}`}>
                  <span className={`truncate font-semibold ${r.state === "sent" || r.state === "skipped" ? "text-ink-3" : "text-ink"}`}>{r.accountName}</span>
                  <span className="truncate text-small text-ink-3">
                    {r.contactName ?? "No one on file"} · {countryLabel(r.country)}
                  </span>
                </span>
                <span className="pt-0.5 text-right text-small font-semibold text-ink-2" aria-label={mark.label} title={mark.label}>
                  {mark.glyph}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {leftOut.length > 0 && (
        <div className="flex flex-col pt-4">
          <button type="button" onClick={() => setShowOut((v) => !v)} aria-expanded={showOut} className="micro flex min-h-11 items-center justify-between hover:text-ink">
            <span>Left out · {leftOut.length}</span>
            <span aria-hidden className={`transition-transform duration-(--duration-quick) ${showOut ? "rotate-180" : ""}`}>
              ▾
            </span>
          </button>
          {showOut && (
            <ul className="lg:max-h-72 lg:overflow-y-auto">
              {leftOut.map((r) => (
                <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-rule py-2.5 pl-3">
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-small font-semibold text-ink-2">{r.accountName}</span>
                    <span className="line-clamp-2 text-[11px] text-ink-3">
                      {EXCLUSION_LABELS[r.exclusion as ExclusionCode] ?? "Left out"}. {r.exclusionNote}
                    </span>
                  </span>
                  {isOverridable(r.exclusion) && r.contactId && status !== "done" ? (
                    <button type="button" onClick={() => include(r, true)} className="h-11 px-3 text-small font-semibold hover:underline" aria-label={`Include ${r.accountName}`}>
                      Include
                    </button>
                  ) : (
                    <span className="px-3 text-[11px] font-semibold tracking-[0.08em] text-ink-3 uppercase">{r.exclusion === "unsubscribed" ? "Never" : "—"}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </nav>
  );

  const placeholder = (msg: ReactNode, action?: ReactNode) => (
    <div className="flex flex-col items-start gap-4 py-10">
      <p className="font-display text-[1.5rem] leading-tight font-semibold tracking-[-0.02em]">{msg}</p>
      {action}
    </div>
  );

  const letter = item ? (
    <div className="mx-auto flex w-full max-w-[48rem] min-w-0 flex-col gap-4">
      {/* Who and why */}
      <div className="flex flex-col gap-1">
        <span className="micro">
          {String(item.position).padStart(2, "0")} of {queue.length} · {STATE_MARK[item.state].label}
          {item.state === "sent" && item.sentAt && ` ${prettyDate(item.sentAt.slice(0, 10))}`}
        </span>
        <p className="text-ink-2">
          <Link href={`/accounts/${item.accountId}`} className="font-semibold text-ink underline decoration-rule underline-offset-4 hover:decoration-ink">
            {item.accountName}
          </Link>
          {" · "}
          {item.whyNow}
        </p>
        {item.contactReason && <p className="text-small text-ink-3">{item.contactReason}</p>}
      </div>

      <article className="relative border border-rule bg-paper px-5 py-7 sm:px-12 sm:py-12" aria-busy={writing} aria-label="Letter">
        <header className="flex items-baseline justify-between gap-4 pb-5 text-small text-ink-3">
          <span className="min-w-0 truncate">
            To <span className="font-semibold text-ink">{item.contactName ?? "nobody yet"}</span>
            {item.contactTitle && <span> · {item.contactTitle}</span>}
            {item.contactEmail && <span className="max-sm:hidden"> &lt;{item.contactEmail}&gt;</span>}
          </span>
          <span className="micro shrink-0">Email{draft ? ` · ${draft.language.toUpperCase()}` : ""}</span>
        </header>

        {current?.missing ? (
          <div className="flex flex-col gap-4 py-6">
            <h2 className="font-display text-[1.5rem] leading-tight font-semibold tracking-[-0.02em]">Not enough to write from yet.</h2>
            <ul className="flex flex-col gap-1 text-ink-2">
              {current.missing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
            <p className="text-small text-ink-3">GTMx only writes from facts it can cite. Add a fact on the account, or skip this one (X).</p>
          </div>
        ) : !item.included ? (
          placeholder("Not in the queue.")
        ) : draft ? (
          <div className={`transition-opacity duration-(--duration-base) ${writing ? "opacity-35" : "opacity-100"}`}>
            <textarea
              value={subject}
              rows={1}
              onChange={(e) => setSubject(e.target.value.replace(/\n/g, " "))}
              onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
              readOnly={readOnly}
              aria-label="Subject"
              placeholder="Subject"
              className="block w-full resize-none [field-sizing:content] border-b border-rule bg-transparent pb-4 font-display text-[1.375rem] leading-tight font-semibold tracking-[-0.02em] outline-none placeholder:text-ink-3 focus:border-ink sm:text-[1.625rem]"
            />
            <textarea
              id="letter-body"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              readOnly={readOnly}
              aria-label="Message"
              spellCheck
              lang={draft.language}
              className="mt-6 block min-h-[16rem] w-full resize-none [field-sizing:content] bg-transparent text-[1rem] leading-[1.7] text-ink outline-none sm:text-[1.0625rem]"
            />
          </div>
        ) : item.state === "queued" && status === "paused" ? (
          placeholder("Paused. Resume the campaign to write this one.", <Button variant="secondary" onClick={() => setCampaignStatus("active")}>Resume</Button>)
        ) : item.state === "queued" && status === "done" ? (
          placeholder("This campaign is done.", <Button variant="secondary" onClick={() => setCampaignStatus("active")}>Resume</Button>)
        ) : item.state === "skipped" && !item.draftId ? (
          placeholder("Skipped before a draft was written.", <Button variant="secondary" onClick={skipOrRestore}>Back in the queue</Button>)
        ) : (
          <div className="flex flex-col gap-4 py-4" aria-label="Writing the draft">
            <div className="h-7 w-2/3 animate-pulse bg-wash" />
            {[92, 100, 84, 96, 60, 0, 88, 70].map((w, i) => (
              <div key={i} className="h-3.5 animate-pulse bg-wash" style={{ width: `${w}%`, animationDelay: `${i * 60}ms`, opacity: w ? undefined : 0 }} />
            ))}
            <span className="micro pt-2">{error ?? "Writing this one…"}</span>
            {error && (
              <Button
                variant="secondary"
                className="self-start"
                onClick={() => {
                  requested.current.delete(item.id);
                  setError(null);
                  setLoaded((l) => ({ ...l }));
                }}
              >
                Try again
              </Button>
            )}
          </div>
        )}

        {draft && item.included && (
          <footer className="mt-8 flex flex-col gap-1 border-t border-rule pt-4 text-small text-ink-3">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1" aria-live="polite">
              <Hint label="Unlike sent mail and this campaign">
                <span className="font-semibold text-ink-2">Quality</span>
              </Hint>
              {quality && (quality.unique ? <span>unique</span> : <Flag>repeats a sent opening</Flag>)}
              {quality && <span aria-hidden>·</span>}
              {quality && (quality.grounded ? <span>grounded</span> : <Flag>no fact up top</Flag>)}
              <span aria-hidden>·</span>
              {variety && !variety.ok ? <Flag>{variety.reasons[0]}</Flag> : <span>varied in this campaign</span>}
              <span aria-hidden>·</span>
              <span>
                {words} words · {readingTime(words)}
              </span>
            </p>
            {variety && variety.rewrites > 0 && variety.ok && <p className="text-[11px]">Rewritten once so it opens differently from the others.</p>}
            {current?.note && <p className="text-[11px]">{current.note}</p>}
          </footer>
        )}
      </article>

      {/* Actions (desktop; the phone has a bar at the bottom) */}
      {item.included && draft && item.state === "drafted" && (
        <div className="flex flex-wrap items-center gap-2 max-lg:hidden">
          {mailto && (
            <Hint label="Opens a new message · O">
              <Button variant="primary" onClick={openOutlook}>
                Open in Outlook <Kbd>O</Kbd>
              </Button>
            </Hint>
          )}
          <Button variant="secondary" onClick={copy}>
            Copy <Kbd>C</Kbd>
          </Button>
          <Hint label="You sent it; log it · S">
            <Button variant="secondary" onClick={() => setSentOpen(true)}>
              Mark as sent <Kbd>S</Kbd>
            </Button>
          </Hint>
          <Button variant="quiet" onClick={rewrite} disabled={writing || status !== "active"}>
            {writing ? "Writing…" : "Rewrite"} <Kbd>R</Kbd>
          </Button>
          <span className="flex-1" />
          <Button variant="quiet" onClick={skipOrRestore} className="text-ink-3">
            Skip <Kbd>X</Kbd>
          </Button>
        </div>
      )}
      {item.state === "skipped" && item.draftId && (
        <div className="flex items-center gap-3 max-lg:hidden">
          <Button variant="secondary" onClick={skipOrRestore}>
            Back in the queue <Kbd>X</Kbd>
          </Button>
        </div>
      )}
      {item.state === "sent" && (
        <p className="text-small text-ink-2">Logged on the timeline. This opening is now off-limits for later drafts.</p>
      )}
      <p className="text-[11px] text-ink-3 max-lg:hidden">J K move · R rewrite · C copy · O Outlook · S sent · X skip · E edit</p>
    </div>
  ) : (
    placeholder("Nothing in the queue.")
  );

  return (
    <main className="min-h-[calc(100dvh-var(--spacing-topbar))]">
      <div className="mx-auto flex w-full max-w-[85rem] flex-col gap-8 px-5 pt-6 pb-40 sm:px-8 lg:gap-10 lg:px-10 lg:pt-10 lg:pb-16">
        <IndexLine index={3} section="Campaigns · Run sheet" meta={`${progress.total} in the queue · one draft at a time, when you open it`} />
        <div className={phoneLetter && view === "run" ? "max-lg:hidden" : ""}>{header}</div>

        {view === "results" ? (
          <CampaignResults results={results} />
        ) : (
          <div className="grid gap-8 lg:grid-cols-[20rem_minmax(0,1fr)] lg:gap-12 xl:grid-cols-[22rem_minmax(0,1fr)]">
            <div className={`lg:sticky lg:top-24 lg:self-start ${phoneLetter ? "max-lg:hidden" : ""}`}>{queueList}</div>
            <div className={`bg-warm -mx-5 px-4 py-5 sm:-mx-8 sm:px-8 lg:mx-0 lg:p-8 ${phoneLetter ? "" : "max-lg:hidden"}`}>
              <button type="button" onClick={() => setPhoneLetter(false)} className="micro mb-2 flex min-h-11 items-center hover:text-ink lg:hidden">
                ← Queue · {progress.sent} of {progress.total} sent
              </button>
              {letter}
            </div>
          </div>
        )}
      </div>

      {/* Phone: one-handed bar, the main action under the right thumb */}
      {view === "run" && phoneLetter && item && item.included && (
        <div className="fixed inset-x-0 bottom-[calc(var(--spacing-tabbar)+env(safe-area-inset-bottom))] z-20 grid grid-cols-[1fr_1fr_1fr_1.4fr] gap-2 border-t border-rule bg-paper px-3 py-2 lg:hidden">
          {item.state === "skipped" ? (
            <Button variant="secondary" className="col-span-4" onClick={skipOrRestore}>
              Back in the queue
            </Button>
          ) : item.state === "sent" ? (
            <Button variant="secondary" className="col-span-4" onClick={() => { const n = nextTodo(items, item.id); if (n) select(n.id); else setPhoneLetter(false); }}>
              Next one →
            </Button>
          ) : (
            <>
              <Button variant="quiet" className="px-1" onClick={skipOrRestore}>
                Skip
              </Button>
              <Button variant="secondary" className="px-1" onClick={rewrite} disabled={!draft || writing || status !== "active"}>
                {writing ? "…" : "Rewrite"}
              </Button>
              {mailto ? (
                <Button variant="secondary" className="px-1" onClick={openOutlook} disabled={!draft}>
                  Mail
                </Button>
              ) : (
                <Button variant="secondary" className="px-1" onClick={copy} disabled={!draft}>
                  Copy
                </Button>
              )}
              <Button variant="primary" className="px-1" onClick={() => setSentOpen(true)} disabled={!draft || item.state !== "drafted"}>
                Sent
              </Button>
            </>
          )}
        </div>
      )}

      <SentDialog defaultDays={initial.campaign.followUpDays ?? 7} open={sentOpen} who={item?.contactName?.split(" ")[0] ?? "them"} channel="email" onClose={() => setSentOpen(false)} onConfirm={confirmSent} />

      <div
        role="status"
        className={`pointer-events-none fixed left-1/2 z-[70] max-w-[90vw] -translate-x-1/2 truncate bg-ink px-4 py-2.5 text-small font-medium text-paper transition-[opacity,transform] duration-(--duration-base) ease-(--ease-out) max-lg:bottom-[calc(var(--spacing-tabbar)+env(safe-area-inset-bottom)+4.5rem)] lg:bottom-8 ${
          toast ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0"
        }`}
      >
        {toast}
      </div>
    </main>
  );
}

function Flag({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
      <span aria-hidden className="size-1.5 bg-signal" />
      {children}
    </span>
  );
}

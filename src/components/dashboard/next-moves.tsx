"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { Suggestion } from "./types";

const CHANNEL = { email: "Email", linkedin: "LinkedIn", call: "Call" } as const;

/**
 * The ink panel: the top three moves, each with one-tap actions.
 * Keys 1, 2, 3 pick a move; the same key again (or Enter) opens its draft.
 */
export function NextMoves({ moves }: { moves: Suggestion[] }) {
  const router = useRouter();
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [sel, setSel] = useState(0);
  const [logging, setLogging] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const shown = moves.filter((m) => !gone.has(m.id)).slice(0, 3);
  const draftHref = (m: Suggestion) => (m.contactId ? `/drafts/new?contactId=${m.contactId}` : `/accounts/${m.accountId}`);

  const act = useCallback(
    async (m: Suggestion, kind: "snooze" | "not_relevant") => {
      if (!m.contactId) return;
      setBusy(true);
      setError(null);
      try {
        const r = await fetch("/api/suggestions/feedback", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ contactId: m.contactId, kind }),
        });
        if (!r.ok) throw new Error();
        setGone((g) => new Set(g).add(m.id));
        setSel(0);
        router.refresh();
      } catch {
        setError("That did not save. Try again.");
      } finally {
        setBusy(false);
      }
    },
    [router],
  );

  async function logCall(m: Suggestion) {
    if (!note.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/accounts/${m.accountId}/notes`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ channel: "call", body: note.trim(), contactIds: m.contactId ? [m.contactId] : [] }),
      });
      if (!r.ok) throw new Error();
      setGone((g) => new Set(g).add(m.id));
      setLogging(null);
      setNote("");
      setSel(0);
      router.refresh();
    } catch {
      setError("That did not save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const n = Number(e.key);
      if (n >= 1 && n <= shown.length) {
        if (sel === n - 1) router.push(draftHref(shown[n - 1]));
        else setSel(n - 1);
      } else if (e.key === "Enter" && shown[sel] && t?.tagName !== "A" && t?.tagName !== "BUTTON") router.push(draftHref(shown[sel]));
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, sel, router]);

  if (shown.length === 0) {
    return (
      <aside aria-label="Next best move" className="flex min-w-0 flex-[2_1_22rem] flex-col gap-4 bg-ink p-7 text-paper">
        <span className="micro text-signal-on-ink">Next best move</span>
        <span className="font-display text-[1.625rem] leading-[1.15] font-semibold tracking-[-0.02em]">Nothing is pressing.</span>
        <span className="text-[#bdbdbd]">No one stands out. Everyone due has been written to recently.</span>
      </aside>
    );
  }

  const link = "flex h-11 items-center px-3 text-small font-semibold text-paper underline-offset-4 hover:underline disabled:opacity-40";

  return (
    <aside aria-label="Next best move" className="flex min-w-0 flex-[2_1_22rem] flex-col gap-5 bg-ink p-7 text-paper">
      <span className="micro text-signal-on-ink">Next best move</span>
      <ol className="flex flex-col">
        {shown.map((m, i) => {
          const open = i === sel;
          return (
            <li key={m.id} className="border-t border-ink-3 first:border-t-0">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setSel(i)}
                className="grid min-h-11 w-full grid-cols-[1.5rem_minmax(0,1fr)] gap-3 py-3 text-left"
              >
                <span className="pt-1 text-[11px] text-[#9a9a9a] tabular">{i + 1}</span>
                <span className="flex min-w-0 flex-col gap-1">
                  <span className={`font-display leading-[1.15] font-semibold tracking-[-0.02em] ${i === 0 ? "text-[1.625rem]" : "text-[1.125rem]"}`}>
                    {m.who ? m.who.split(",")[0] : m.org}
                    <span className="font-normal text-[#bdbdbd]"> · {m.org}</span>
                  </span>
                  <span className="text-[#bdbdbd]">{m.why}</span>
                </span>
              </button>
              {open && (
                <div className="flex flex-col gap-3 pb-4 pl-[2.25rem]">
                  <span className="text-small text-[#9a9a9a]">
                    {m.channel ? CHANNEL[m.channel] : "Email"}
                    {m.angle ? ` · ${m.angle}` : ""}
                  </span>
                  {logging === m.id ? (
                    <form
                      className="flex flex-col gap-2 sm:flex-row"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void logCall(m);
                      }}
                    >
                      <input
                        autoFocus
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="What happened on the call?"
                        aria-label="Call note"
                        maxLength={500}
                        className="h-11 w-full min-w-0 shrink-0 border border-ink-3 bg-transparent px-3 text-paper sm:w-auto sm:flex-1 placeholder:text-[#8a8a8a] focus:border-paper focus:outline-none"
                      />
                      <button type="submit" disabled={busy || !note.trim()} className="flex h-11 shrink-0 items-center justify-center bg-paper px-5 font-semibold text-ink disabled:opacity-40">
                        Save
                      </button>
                    </form>
                  ) : (
                    <div className="flex flex-wrap items-center gap-x-1">
                      <Link
                        href={draftHref(m)}
                        className="flex h-11 items-center bg-paper px-5 font-semibold text-ink transition-transform duration-(--duration-quick) active:scale-[0.98]"
                      >
                        Draft
                      </Link>
                      <button type="button" className={link} onClick={() => setLogging(m.id)}>
                        Log call
                      </button>
                      <button type="button" className={link} disabled={busy || !m.contactId} onClick={() => act(m, "snooze")}>
                        Snooze 1 week
                      </button>
                      <button type="button" className={link} disabled={busy || !m.contactId} onClick={() => act(m, "not_relevant")}>
                        Not relevant
                      </button>
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {error && (
        <p role="alert" className="text-small text-signal-on-ink">
          {error}
        </p>
      )}
      <p className="mt-auto hidden text-[11px] tracking-[0.08em] text-[#9a9a9a] uppercase sm:block">Press 1, 2 or 3. Again to draft.</p>
    </aside>
  );
}

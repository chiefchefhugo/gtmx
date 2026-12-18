"use client";

import "./palette.css";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Icon } from "../ui/icon";
import { ACTIONS, hitsToItems, parseRecents, pushRecent, rankItems, type PaletteItem, type SearchHit } from "./rank";

const RECENT_KEY = "gtmx.recent";
const FOCUSABLE = 'button, [href], input, [tabindex]:not([tabindex="-1"])';

type Group = { id: string; title: string; items: PaletteItem[] };

/**
 * Command palette: combobox over a listbox. Cmd/Ctrl+K opens it.
 * Popover on desktop (the one allowed shadow), full-screen sheet on phones.
 */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const router = useRouter();
  const uid = useId();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<PaletteItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [recents, setRecents] = useState<PaletteItem[]>([]);
  const [active, setActive] = useState(0);
  const [mode, setMode] = useState<"search" | "followup">("search");
  const [status, setStatus] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  const close = useCallback(() => onOpenChange(false), [onOpenChange]);

  // Global shortcut.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  // Reset on open, restore focus on close.
  useEffect(() => {
    if (!open) return;
    returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setQuery("");
    setHits([]);
    setActive(0);
    setMode("search");
    setStatus(null);
    try {
      setRecents(parseRecents(localStorage.getItem(RECENT_KEY)));
    } catch {
      setRecents([]);
    }
    input.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
      returnTo.current?.focus?.();
    };
  }, [open]);

  // Debounced search.
  useEffect(() => {
    if (!open || mode !== "search") return;
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const ctl = new AbortController();
    const t = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}&limit=5`, { signal: ctl.signal });
        const data = (await res.json()) as { items: SearchHit[] };
        setHits(hitsToItems(data.items ?? []));
        setSearching(false);
      } catch (err) {
        if ((err as Error).name !== "AbortError") setSearching(false);
      }
    }, 120);
    return () => {
      window.clearTimeout(t);
      ctl.abort();
    };
  }, [query, open, mode]);

  const groups = useMemo<Group[]>(() => {
    if (mode !== "search") return [];
    const q = query.trim();
    const g: Group[] = [];
    if (!q) {
      if (recents.length) g.push({ id: "recent", title: "Recent", items: recents });
      g.push({ id: "actions", title: "Actions", items: ACTIONS });
      return g;
    }
    const acts = rankItems(ACTIONS, q);
    const by = (k: PaletteItem["kind"]) => hits.filter((h) => h.kind === k);
    const draft = hits.filter((h) => h.kind === "action");
    if (by("account").length) g.push({ id: "accounts", title: "Accounts", items: by("account") });
    if (by("contact").length) g.push({ id: "people", title: "People", items: [...by("contact"), ...draft] });
    if (by("interaction").length) g.push({ id: "messages", title: "Messages", items: by("interaction") });
    if (acts.length) g.push({ id: "actions", title: "Actions", items: acts });
    return g;
  }, [mode, query, hits, recents]);

  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  useEffect(() => setActive(0), [query, mode]);
  useEffect(() => {
    list.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  async function addFollowUp() {
    const title = query.trim();
    if (!title) return;
    const due = new Date();
    due.setDate(due.getDate() + 1);
    due.setHours(9, 0, 0, 0);
    setStatus("Adding");
    try {
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ type: "follow_up", title, dueAt: due.toISOString() }),
      });
      if (!res.ok) throw new Error();
      close();
      router.refresh();
    } catch {
      setStatus("Could not add the follow-up");
    }
  }

  function choose(item: PaletteItem) {
    if (item.href === "#followup") {
      setMode("followup");
      setQuery("");
      setStatus(null);
      return;
    }
    if (item.kind !== "action" || item.id.startsWith("d-")) {
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(pushRecent(recents, item)));
      } catch {
        /* storage unavailable */
      }
    }
    close();
    router.push(item.href);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      if (mode === "followup") {
        setMode("search");
        setQuery("");
      } else close();
    } else if (e.key === "Tab") {
      // Focus trap: cycle within the dialog.
      const els = Array.from(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
      if (els.length === 0) return;
      const first = els[0];
      const last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    } else if (mode === "followup") {
      if (e.key === "Enter") {
        e.preventDefault();
        void addFollowUp();
      }
    } else if (e.key === "ArrowDown" && flat.length) {
      e.preventDefault();
      setActive((a) => (a + 1) % flat.length);
    } else if (e.key === "ArrowUp" && flat.length) {
      e.preventDefault();
      setActive((a) => (a - 1 + flat.length) % flat.length);
    } else if (e.key === "Home" && flat.length && !query) {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End" && flat.length && !query) {
      e.preventDefault();
      setActive(flat.length - 1);
    } else if (e.key === "Enter" && flat[active]) {
      e.preventDefault();
      choose(flat[active]);
    }
  }

  if (!open) return null;

  const listId = `${uid}-list`;
  const optId = (i: number) => `${uid}-opt-${i}`;
  let idx = -1;
  const empty = mode === "search" && query.trim().length >= 2 && !searching && flat.length === 0;

  return (
    <div className="fixed inset-0 z-[60]" onKeyDown={onKeyDown}>
      <div className="palette-scrim absolute inset-0 bg-ink/30 max-sm:hidden" aria-hidden onClick={close} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="palette-panel absolute inset-0 flex flex-col bg-paper pt-[env(safe-area-inset-top)] sm:pt-0 sm:inset-x-auto sm:top-[12vh] sm:left-1/2 sm:max-h-[min(34rem,76vh)] sm:w-[40rem] sm:-translate-x-1/2 sm:border sm:border-ink sm:shadow-[0_16px_48px_rgba(10,10,10,0.18)]"
      >
        <div className="flex h-14 shrink-0 items-center gap-3 border-b border-ink px-4">
          <Icon name="search" size={18} />
          <input
            ref={input}
            role="combobox"
            aria-expanded={mode === "search"}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={mode === "search" && flat.length ? optId(active) : undefined}
            aria-label={mode === "followup" ? "Follow-up" : "Search accounts, people, messages"}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={mode === "followup" ? "What needs following up? Enter adds it for tomorrow" : "Search accounts, people, messages"}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            className="h-full min-w-0 flex-1 bg-transparent text-[1rem] outline-none placeholder:text-ink-3"
          />
          <button
            type="button"
            onClick={close}
            aria-label="Esc, close search"
            className="micro -mr-3 inline-flex h-11 min-w-11 items-center justify-center px-3 hover:text-ink"
          >
            Esc
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {mode === "followup" ? (
            <p className="px-4 py-5 text-small text-ink-3" role="status">
              {status ?? "Type the follow-up and press Enter. Esc goes back."}
            </p>
          ) : (
            <ul ref={list} id={listId} role="listbox" aria-label="Results" className="pb-2">
              {groups.map((g) => (
                <li key={g.id} role="presentation">
                  <ul role="group" aria-labelledby={`${uid}-${g.id}`}>
                    <li role="presentation" id={`${uid}-${g.id}`} className="micro px-4 pt-4 pb-1.5">
                      {g.title}
                    </li>
                    {g.items.map((item) => {
                      idx += 1;
                      const i = idx;
                      const on = i === active;
                      return (
                        <li
                          key={`${g.id}-${item.id}`}
                          id={optId(i)}
                          data-idx={i}
                          role="option"
                          aria-selected={on}
                          onMouseMove={() => active !== i && setActive(i)}
                          onClick={() => choose(item)}
                          className={`relative flex min-h-11 cursor-pointer flex-col justify-center gap-0.5 px-4 py-2.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4 ${on ? "bg-wash" : ""}`}
                        >
                          {on && <span aria-hidden className="absolute inset-y-2 left-0 w-0.5 bg-signal" />}
                          <span className="min-w-0 truncate font-semibold">{item.label}</span>
                          {item.hint && <span className="min-w-0 truncate text-small text-ink-3 sm:max-w-[45%]">{item.hint}</span>}
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))}
              {(searching || empty) && (
                <li role="presentation" className="px-4 py-4 text-small text-ink-3" aria-live="polite">
                  {searching ? "Searching" : `Nothing found for "${query.trim()}". Try a company, a person or a driver name.`}
                </li>
              )}
            </ul>
          )}
        </div>

        <div className="micro hidden shrink-0 justify-between border-t border-rule px-4 py-2 sm:flex">
          <span>Up and down to move</span>
          <span>Enter to open</span>
        </div>
      </div>
    </div>
  );
}

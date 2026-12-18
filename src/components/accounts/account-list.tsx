"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { loadAccounts } from "@/app/(app)/accounts/actions";
import type { AccountListItem, Page } from "@/lib/types";
import { Hint } from "../ui/hint";
import { Icon } from "../ui/icon";
import { Empty, EmptyButton, EmptyLink } from "../ui/section";

const SORTS = [
  { key: "name", label: "A–Z", hint: "Alphabetical" },
  { key: "recent", label: "Recent", hint: "Last touched first" },
  { key: "driver", label: "Drivers", hint: "Most driver exposure" },
];
const STATUSES = ["prospect", "engaged", "customer", "paused", "disqualified"] as const;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const VIEWS_KEY = "gtmx.accounts.views";
const GRID = "md:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)_5rem]";

type Team = { id: string; name: string }[];
type Filters = { owner: string; status: string; starred: boolean; country: string; driver: string; driverName?: string };
type View = { name: string; qs: string };

const ago = (d: Date | string | null) => {
  if (!d) return "Never";
  const days = Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000);
  if (days < 1) return "Today";
  if (days < 30) return `${days}d ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
};

const chip = (on: boolean) =>
  `inline-flex h-9 items-center gap-1.5 border px-3 text-small font-semibold transition-colors duration-(--duration-quick) ${
    on ? "border-ink bg-ink text-paper" : "border-line text-ink-2 hover:border-ink hover:text-ink"
  }`;

/**
 * Accounts ledger. Filters live in the URL (shareable, survives reload); saved views keep a
 * query string in localStorage. Keyset pages of 60 load while scrolling and off-screen rows skip
 * layout and paint (content-visibility), which keeps 3,000 rows at 60fps without a windowing library.
 */
export function AccountList({
  initial,
  q,
  sort,
  filters,
  team,
}: {
  initial: Page<AccountListItem>;
  q: string;
  sort: string;
  filters: Filters;
  team: Team;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [items, setItems] = useState(initial.items);
  const [cursor, setCursor] = useState(initial.nextCursor);
  const [query, setQuery] = useState(q);
  const [loading, startLoading] = useTransition();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [views, setViews] = useState<View[]>([]);
  const [naming, setNaming] = useState(false);
  const [viewName, setViewName] = useState("");
  const anchor = useRef<number | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);

  // New server results (search or filter change): replace the list, keep the input and its focus.
  const [shown, setShown] = useState(initial);
  if (shown !== initial) {
    setShown(initial);
    setItems(initial.items);
    setCursor(initial.nextCursor);
    setSelected(new Set());
    anchor.current = null;
  }

  useEffect(() => {
    try {
      setViews(JSON.parse(localStorage.getItem(VIEWS_KEY) ?? "[]"));
    } catch {
      /* unreadable storage: start empty */
    }
  }, []);
  const saveViews = (v: View[]) => {
    setViews(v);
    try {
      localStorage.setItem(VIEWS_KEY, JSON.stringify(v));
    } catch {
      /* storage full or blocked */
    }
  };

  const setParams = useCallback(
    (patch: Record<string, string | null>) => {
      const p = new URLSearchParams(sp.toString());
      for (const [k, v] of Object.entries(patch)) (v ? p.set(k, v) : p.delete(k));
      if (p.get("sort") === "name") p.delete("sort");
      router.replace(`${pathname}${p.size ? `?${p}` : ""}`, { scroll: false });
    },
    [sp, pathname, router],
  );

  // Debounced search into the URL.
  useEffect(() => {
    if (query === q) return;
    const t = window.setTimeout(() => setParams({ q: query || null }), 220);
    return () => window.clearTimeout(t);
  }, [query, q, setParams]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !cursor) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries[0].isIntersecting || loading) return;
        startLoading(async () => {
          const next = await loadAccounts({ q, sort, owner: filters.owner, status: filters.status, starred: filters.starred ? "1" : "", country: filters.country, driver: filters.driver, cursor });
          setItems((xs) => [...xs, ...next.items]);
          setCursor(next.nextCursor);
        });
      },
      { rootMargin: "800px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [cursor, q, sort, filters, loading]);

  const sortHref = (key: string) => {
    const p = new URLSearchParams(sp.toString());
    if (key === "name") p.delete("sort");
    else p.set("sort", key);
    return `${pathname}${p.size ? `?${p}` : ""}`;
  };

  const toggle = (i: number, shift: boolean) => {
    const from = anchor.current;
    setSelected((cur) => {
      const next = new Set(cur);
      if (shift && from !== null) {
        const [a, b] = [Math.min(from, i), Math.max(from, i)];
        const on = !cur.has(items[i].id);
        for (let k = a; k <= b; k++) (on ? next.add(items[k].id) : next.delete(items[k].id));
      } else {
        const id = items[i].id;
        if (next.has(id)) next.delete(id);
        else next.add(id);
      }
      return next;
    });
    anchor.current = i;
  };

  const bulk = async (patch: { starred?: boolean; ownerId?: string | null; status?: string }, done: string) => {
    const ids = [...selected];
    setBusy(true);
    setNotice(null);
    try {
      for (let i = 0; i < ids.length; i += 500) {
        const res = await fetch("/api/accounts/bulk", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ids: ids.slice(i, i + 500), patch }),
        });
        if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Update failed");
      }
      const ownerName = patch.ownerId ? (team.find((t) => t.id === patch.ownerId)?.name ?? null) : null;
      setItems((xs) =>
        xs.map((a) =>
          selected.has(a.id)
            ? {
                ...a,
                ...(patch.starred !== undefined ? { starred: patch.starred } : {}),
                ...(patch.status ? { status: patch.status as AccountListItem["status"] } : {}),
                ...(patch.ownerId !== undefined ? { ownerName } : {}),
              }
            : a,
        ),
      );
      setNotice(`${ids.length.toLocaleString("en-GB")} accounts ${done}.`);
      setSelected(new Set());
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const hasFilter = !!(filters.owner || filters.status || filters.starred || filters.country || filters.driver);
  const ownerName = team.find((t) => t.id === filters.owner)?.name;
  const allOn = items.length > 0 && selected.size === items.length;
  const saveView = () => {
    const name = viewName.trim();
    if (!name) return;
    saveViews([...views.filter((v) => v.name !== name), { name, qs: sp.toString() }]);
    setNaming(false);
    setViewName("");
  };

  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-3">
        <label className="flex h-11 w-full max-w-md items-center gap-2.5 border border-rule bg-warm px-3.5 text-ink-3 focus-within:border-ink">
          <Icon name="search" size={16} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Name, domain or business ID"
            aria-label="Search accounts"
            className="min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-3"
          />
        </label>
        <nav aria-label="Sort" className="flex">
          {SORTS.map((s) => (
            <Hint key={s.key} label={s.hint}>
              <Link
                href={sortHref(s.key)}
                replace
                scroll={false}
                aria-current={s.key === sort ? "true" : undefined}
                className={`flex h-11 items-center px-3 text-small font-semibold transition-colors duration-(--duration-quick) md:h-9 ${
                  s.key === sort ? "bg-ink text-paper" : "text-ink-3 hover:text-ink"
                }`}
              >
                {s.label}
              </Link>
            </Hint>
          ))}
        </nav>
      </div>

      <div role="group" aria-label="Filters" className="flex flex-wrap items-center gap-2 pb-4">
        <select
          aria-label="Owner"
          value={filters.owner}
          onChange={(e) => setParams({ owner: e.target.value || null })}
          className={`${chip(!!filters.owner)} cursor-pointer appearance-none bg-transparent pr-3 ${filters.owner ? "bg-ink" : ""}`}
        >
          <option value="">Owner: any</option>
          {team.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Status"
          value={filters.status}
          onChange={(e) => setParams({ status: e.target.value || null })}
          className={`${chip(!!filters.status)} cursor-pointer appearance-none bg-transparent pr-3 ${filters.status ? "bg-ink" : ""}`}
        >
          <option value="">Status: any</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {cap(s)}
            </option>
          ))}
        </select>
        <button type="button" aria-pressed={filters.starred} onClick={() => setParams({ starred: filters.starred ? null : "1" })} className={chip(filters.starred)}>
          <span aria-hidden className={`size-1.5 ${filters.starred ? "bg-paper" : "bg-signal"}`} />
          Starred
        </button>
        {filters.country && (
          <button type="button" onClick={() => setParams({ country: null })} className={chip(true)} aria-label={`Country ${filters.country}, remove filter`}>
            Country {filters.country} <span aria-hidden>×</span>
          </button>
        )}
        {filters.driver && (
          <button type="button" onClick={() => setParams({ driver: null })} className={`${chip(true)} max-w-full`} aria-label={`Driver ${filters.driverName ?? ""}, remove filter`}>
            <span className="truncate">{filters.driverName ?? "Driver"}</span> <span aria-hidden>×</span>
          </button>
        )}
        {hasFilter && (
          <button type="button" onClick={() => setParams({ owner: null, status: null, starred: null, country: null, driver: null })} className="h-9 px-2 text-small font-semibold text-ink-3 hover:text-ink">
            Clear
          </button>
        )}
        <span className="mx-1 hidden h-5 w-px bg-rule sm:block" aria-hidden />
        {views.map((v) => (
          <span key={v.name} className="inline-flex">
            <Link href={`${pathname}${v.qs ? `?${v.qs}` : ""}`} replace scroll={false} className={`${chip(v.qs === sp.toString())} border-r-0`}>
              {v.name}
            </Link>
            <Hint label="Delete this view">
              <button
                type="button"
                aria-label={`Delete view ${v.name}`}
                onClick={() => saveViews(views.filter((x) => x.name !== v.name))}
                className="inline-flex h-9 w-9 items-center justify-center border border-line text-ink-3 transition-[color,border-color,transform] duration-(--duration-quick) hover:border-ink hover:text-ink active:scale-95"
              >
                ×
              </button>
            </Hint>
          </span>
        ))}
        {naming ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveView();
            }}
            className="flex"
          >
            <input
              autoFocus
              value={viewName}
              onChange={(e) => setViewName(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setNaming(false)}
              maxLength={30}
              placeholder="View name"
              aria-label="View name"
              className="h-9 w-36 border border-ink px-2 text-small outline-none"
            />
            <button className="h-9 bg-ink px-3 text-small font-semibold text-paper">Save</button>
          </form>
        ) : (
          <Hint label="Save these filters">
            <button type="button" onClick={() => setNaming(true)} className="h-9 px-2 text-small font-semibold text-ink-3 hover:text-ink">
              + Save view
            </button>
          </Hint>
        )}
        {ownerName && <span className="sr-only">Filtered by owner {ownerName}</span>}
      </div>

      <div className={`micro hidden grid-cols-[2.5rem_minmax(0,1fr)] items-center border-b border-ink pr-3 pb-2 md:grid`}>
        <input
          type="checkbox"
          aria-label="Select all loaded accounts"
          checked={allOn}
          onChange={() => setSelected(allOn ? new Set() : new Set(items.slice(0, 500).map((a) => a.id)))}
          className="size-4 justify-self-center accent-ink"
        />
        <span className={`grid gap-4 ${GRID}`}>
          <span>Account</span>
          <span>Owner</span>
          <span>Operates in</span>
          <span>Industry</span>
          <span className="text-right">Touched</span>
        </span>
      </div>

      {items.length === 0 ? (
        <Empty
          action={
            q || hasFilter ? (
              <EmptyButton onClick={() => setParams({ q: null, owner: null, status: null, starred: null, country: null, driver: null })}>Clear search and filters</EmptyButton>
            ) : (
              <EmptyLink href="/import">Import accounts</EmptyLink>
            )
          }
        >
          {q || hasFilter ? "No accounts match. Loosen a filter or check the spelling." : "No accounts yet. A spreadsheet from your CRM is the fastest start."}
        </Empty>
      ) : (
        <ul>
          {items.map((a, i) => {
            const on = selected.has(a.id);
            return (
              <li
                key={a.id}
                className={`grid grid-cols-[2.75rem_minmax(0,1fr)] border-b border-rule [content-visibility:auto] [contain-intrinsic-size:auto_4.25rem] md:grid-cols-[2.5rem_minmax(0,1fr)] md:[contain-intrinsic-size:auto_3.5rem] ${on ? "bg-wash" : ""}`}
              >
                <label className="flex min-h-11 cursor-pointer items-center justify-center">
                  <input
                    type="checkbox"
                    checked={on}
                    aria-label={`Select ${a.name}`}
                    onChange={() => undefined}
                    onClick={(e) => toggle(i, e.shiftKey)}
                    className="size-4 accent-ink"
                  />
                </label>
                <Link
                  href={`/accounts/${a.id}`}
                  className={`row-mark grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 py-3 pr-3 md:items-center ${GRID}`}
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-semibold">
                      {a.starred && <span className="mr-1.5 inline-block size-1.5 bg-signal align-middle" aria-label="Starred" />}
                      {a.name}
                    </span>
                    <span className="truncate text-small text-ink-3">{a.domain ?? `${a.contactCount} contacts`}</span>
                  </span>
                  <span className="truncate text-ink-2 max-md:hidden">{a.ownerName ?? "Unassigned"}</span>
                  <span className="truncate tabular text-ink-2 max-md:col-start-1 max-md:text-small max-md:text-ink-3">
                    {(a.countries.length ? a.countries : [a.hqCountry]).filter(Boolean).join(" · ")}
                  </span>
                  <span className="truncate text-ink-2 max-md:hidden">{a.industry ?? ""}</span>
                  <span className="text-right text-small tabular text-ink-3 max-md:col-start-2 max-md:row-start-1">{ago(a.lastTouchAt)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <div ref={sentinel} aria-hidden className="h-px" />
      {loading && <p className="py-4 text-small text-ink-3">Loading more…</p>}
      {!cursor && items.length > 0 && <p className="py-6 text-small text-ink-3">End of list · {items.length.toLocaleString("en-GB")} shown</p>}
      <p role="status" className="sr-only">{notice}</p>

      {(selected.size > 0 || notice) && (
        <div className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] z-40 flex justify-center px-3 md:bottom-6">
          <div className="flex w-full max-w-4xl flex-wrap items-center gap-2 bg-ink px-3 py-2 text-paper ">
            {selected.size > 0 ? (
              <>
                <span className="mr-auto px-1 text-small font-semibold tabular">{selected.size.toLocaleString("en-GB")} selected</span>
                <button disabled={busy} onClick={() => bulk({ starred: true }, "starred")} className="h-11 px-3 text-small font-semibold hover:bg-ink-2 disabled:opacity-40">
                  Star
                </button>
                <button disabled={busy} onClick={() => bulk({ starred: false }, "unstarred")} className="h-11 px-3 text-small font-semibold hover:bg-ink-2 disabled:opacity-40">
                  Unstar
                </button>
                <select
                  aria-label="Assign owner"
                  disabled={busy}
                  value=""
                  onChange={(e) => e.target.value && bulk({ ownerId: e.target.value === "none" ? null : e.target.value }, "reassigned")}
                  className="h-11 cursor-pointer bg-ink px-2 text-small font-semibold hover:bg-ink-2"
                >
                  <option value="">Assign owner</option>
                  <option value="none">Unassigned</option>
                  {team.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Set status"
                  disabled={busy}
                  value=""
                  onChange={(e) => e.target.value && bulk({ status: e.target.value }, "updated")}
                  className="h-11 cursor-pointer bg-ink px-2 text-small font-semibold hover:bg-ink-2"
                >
                  <option value="">Set status</option>
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {cap(s)}
                    </option>
                  ))}
                </select>
                <button onClick={() => setSelected(new Set())} className="h-11 px-3 text-small text-paper/80 hover:text-paper">
                  Clear
                </button>
              </>
            ) : (
              <>
                <span className="mr-auto px-1 text-small font-semibold">{notice}</span>
                <button onClick={() => setNotice(null)} className="h-11 px-3 text-small hover:text-paper/80">
                  Dismiss
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

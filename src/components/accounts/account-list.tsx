"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { loadAccounts } from "@/app/(app)/accounts/actions";
import type { AccountListItem, Page } from "@/lib/types";
import { Hint } from "../ui/hint";
import { Icon } from "../ui/icon";
import { Empty } from "../ui/section";

const SORTS = [
  { key: "name", label: "A–Z", hint: "Alphabetical" },
  { key: "recent", label: "Recent", hint: "Last touched first" },
  { key: "mandate", label: "Mandate", hint: "Most mandate exposure" },
];

const ago = (d: Date | string | null) => {
  if (!d) return "Never";
  const days = Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000);
  if (days < 1) return "Today";
  if (days < 30) return `${days}d ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
};

/**
 * Accounts list for thousands of rows: keyset pages of 60 load as you scroll,
 * and off-screen rows skip layout and paint (content-visibility), so scrolling stays at 60fps.
 */
export function AccountList({ initial, q, sort }: { initial: Page<AccountListItem>; q: string; sort: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [items, setItems] = useState(initial.items);
  const [cursor, setCursor] = useState(initial.nextCursor);
  const [query, setQuery] = useState(q);
  const [loading, startLoading] = useTransition();
  const sentinel = useRef<HTMLDivElement>(null);

  // New server results for a new search: replace the list, keep the input (and its focus).
  const [shown, setShown] = useState(initial);
  if (shown !== initial) {
    setShown(initial);
    setItems(initial.items);
    setCursor(initial.nextCursor);
  }

  // Debounced search into the URL, so it survives reloads and back.
  useEffect(() => {
    if (query === q) return;
    const t = window.setTimeout(() => {
      const p = new URLSearchParams();
      if (query) p.set("q", query);
      if (sort !== "name") p.set("sort", sort);
      router.replace(`${pathname}${p.size ? `?${p}` : ""}`, { scroll: false });
    }, 220);
    return () => window.clearTimeout(t);
  }, [query, q, sort, pathname, router]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !cursor) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries[0].isIntersecting || loading) return;
        startLoading(async () => {
          const next = await loadAccounts({ q, sort, cursor });
          setItems((xs) => [...xs, ...next.items]);
          setCursor(next.nextCursor);
        });
      },
      { rootMargin: "800px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [cursor, q, sort, loading]);

  const sortHref = (key: string) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (key !== "name") p.set("sort", key);
    return `${pathname}${p.size ? `?${p}` : ""}`;
  };

  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4">
        <label className="flex h-11 w-full max-w-md items-center gap-2.5 border border-line px-3.5 text-ink-3 focus-within:border-ink">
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
                className={`flex h-9 items-center px-3 text-small font-semibold transition-colors duration-(--duration-quick) ${
                  s.key === sort ? "bg-ink text-paper" : "text-ink-3 hover:text-ink"
                }`}
              >
                {s.label}
              </Link>
            </Hint>
          ))}
        </nav>
      </div>

      <div className="hidden grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)_5rem] gap-4 border-b border-ink pb-2 eyebrow text-ink-3 md:grid">
        <span>Account</span>
        <span>Owner</span>
        <span>Operates in</span>
        <span>Industry</span>
        <span className="text-right">Touched</span>
      </div>

      {items.length === 0 ? (
        <Empty>No accounts match “{q}”.</Empty>
      ) : (
        <ul>
          {items.map((a) => (
            <li key={a.id} className="[content-visibility:auto] [contain-intrinsic-size:auto_4.25rem] md:[contain-intrinsic-size:auto_3.5rem]">
              <Link
                href={`/accounts/${a.id}`}
                className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 border-b border-rule px-1 py-3 transition-colors duration-(--duration-quick) hover:bg-hover md:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)_5rem] md:items-center"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-semibold">
                    {a.starred && <span className="mr-1.5 inline-block size-2 bg-signal align-middle" aria-label="Starred" />}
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
          ))}
        </ul>
      )}
      <div ref={sentinel} aria-hidden className="h-px" />
      {loading && <p className="py-4 text-small text-ink-3">Loading more…</p>}
      {!cursor && items.length > 0 && <p className="py-6 text-small text-ink-3">End of list · {items.length.toLocaleString("en-GB")} shown</p>}
    </div>
  );
}

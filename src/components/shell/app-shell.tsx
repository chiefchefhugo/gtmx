"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Hint } from "../ui/hint";
import { ToastProvider } from "../ui/toast";
import { CommandPalette } from "../palette/command-palette";
import { Icon } from "../ui/icon";
import { NAV, navIndex } from "./nav";
import { routeSkeleton } from "./route-skeleton";
import { directionFor, skeletonShownFor } from "./page-transition";
import { UserMenu } from "./user-menu";
import { LogCallSheet } from "../calls/log-call-sheet";
import { openLogCall } from "../calls/launch";
import { DemoGuide, type DemoShell } from "../onboarding/demo-guide"; // onboarding stream

type Badges = Partial<Record<string, { count: number; urgent?: boolean }>>;

/**
 * App shell (v2).
 * Desktop: sticky 64px top bar, numbered tabs with one red underline that slides between them.
 * Phone: four-tab bottom bar plus a voice button.
 * All movement is transform-only.
 */
/** Phone tab bar: the call button sits in the middle slot, between the 2nd and 3rd tabs, so nothing floats over content. */
const CALL_SLOT = 2;
function tabSlot(i: number) {
  return i < CALL_SLOT ? i : i + 1;
}

export function AppShell({
  children,
  badges = {},
  user,
  demo = null,
}: {
  children: ReactNode;
  badges?: Badges;
  user: { initials: string; name: string; meta: string };
  /** onboarding stream: set only in a demo workspace (GTMX_DEMO=1). */
  demo?: DemoShell | null;
}) {
  const pathname = usePathname();
  const [paletteOpen, setPaletteOpen] = useState(false);

  // quality stream: instant feedback. Any in-app link click moves the tab underline and swaps in
  // the destination's skeleton in the same frame, while the server renders the next screen.
  // Cleared when the new path commits (or after 10s, e.g. a cancelled navigation).
  const [pending, setPending] = useState<{ from: string; href: string } | null>(null);
  const waiting = pending && pending.from === pathname ? pending.href : null;
  const active = navIndex(waiting ?? pathname);
  useEffect(() => {
    // Capture phase: next/link calls preventDefault in its own handler, so we look before it does.
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      // Only app screens (downloads, /api and public pages keep their normal behaviour).
      if (!routeSkeleton(url.pathname)) return;
      setPending({ from: location.pathname, href: url.pathname });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  useEffect(() => {
    if (!waiting) return;
    const t = window.setTimeout(() => setPending(null), 10_000);
    return () => window.clearTimeout(t);
  }, [waiting]);
  const skeleton = waiting ? routeSkeleton(waiting) : null;
  // The skeleton takes the slide; the real screen then fades in over it.
  const skeletonDir = waiting ? directionFor(pathname, waiting) : "none";
  useLayoutEffect(() => skeletonShownFor(skeleton ? waiting : null), [skeleton, waiting]);
  const mobileNav = NAV.filter((n) => n.mobile);
  const mobileActive = mobileNav.findIndex((n) => n === NAV[active]);

  // Measure the active tab so the underline can slide to it.
  const tabs = useRef<(HTMLAnchorElement | null)[]>([]);
  const navRef = useRef<HTMLElement>(null);
  const [bar, setBar] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const el = tabs.current[active];
      const nav = navRef.current;
      if (!el || !nav) return setBar(null);
      const a = el.getBoundingClientRect();
      const b = nav.getBoundingClientRect();
      setBar({ x: a.left - b.left, w: a.width });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [active]);

  return (
    <ToastProvider>
    <div className="relative min-h-dvh">
      {/* quality stream: skip link, first in tab order, visible on focus */}
      <a
        href="#content"
        className="fixed top-2 left-2 z-[80] -translate-y-24 bg-ink px-4 py-3 font-semibold text-paper focus-visible:translate-y-0 print:hidden"
      >
        Skip to content
      </a>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      {/* calls stream: Log call sheet, opened from the mic buttons, account page and Today */}
      <LogCallSheet />
      {/* Desktop top bar */}
      <header className="sticky top-0 z-30 hidden print:!hidden h-(--spacing-topbar) items-center gap-8 border-b border-rule bg-paper/85 px-10 backdrop-blur-md lg:flex">
        <Link href="/" className="flex items-center gap-2.5" aria-label="GTMx home">
          <span aria-hidden className="size-3.5 bg-signal" />
          <span className="font-display text-xl font-bold tracking-[-0.02em]">GTMx</span>
        </Link>

        <nav ref={navRef} aria-label="Main" className="relative mx-auto flex h-full gap-7">
          {NAV.map((item, i) => {
            const badge = badges[item.href];
            const isActive = i === active;
            return (
              <Hint key={item.href} label={item.hint} side="bottom" className="relative flex h-full">
                <Link
                  ref={(el) => {
                    tabs.current[i] = el;
                  }}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`flex h-full items-center gap-1.5 transition-colors duration-(--duration-quick) ${
                    isActive ? "font-semibold text-ink" : "text-ink-2 hover:text-ink"
                  }`}
                >
                  <span className="text-[11px] font-medium text-ink-3 tabular">{String(i + 1).padStart(2, "0")}</span>
                  {item.label}
                  {badge && badge.count > 0 && (
                    <sup className={`text-[10px] tabular ${badge.urgent ? "text-signal" : "text-ink-3"}`}>{badge.count}</sup>
                  )}
                </Link>
              </Hint>
            );
          })}
          <span
            aria-hidden
            className="pointer-events-none absolute bottom-0 left-0 h-0.5 w-full origin-left bg-signal transition-[transform,opacity] duration-(--duration-base) ease-(--ease-out)"
            style={{
              transform: bar ? `translate3d(${bar.x}px,0,0) scaleX(${bar.w / 1000})` : "scaleX(0)",
              width: 1000,
              opacity: bar ? 1 : 0,
            }}
          />
        </nav>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-haspopup="dialog"
            aria-keyshortcuts="Meta+K Control+K"
            className="flex h-9 w-48 items-center gap-2 border border-rule bg-warm px-3 text-[13px] text-ink-3 transition-colors duration-(--duration-quick) hover:border-ink"
          >
            <Icon name="search" size={14} />
            <span className="flex-1 text-left">Search</span>
            <kbd aria-hidden className="font-sans text-[11px]">⌘K</kbd>
          </button>
          <Hint label="Log a call" side="bottom">
            <button
              type="button"
              onClick={() => openLogCall()}
              aria-label="Log a call"
              className="flex size-9 items-center justify-center border border-rule transition-colors duration-(--duration-quick) hover:border-ink"
            >
              <Icon name="mic" size={16} />
            </button>
          </Hint>
          {/* m365 stream: avatar menu with Settings */}
          <UserMenu user={user} />
        </div>
      </header>

      {/* m365 stream: phone avatar menu (Settings), top right where the index line is empty */}
      <div className="absolute top-[calc(0.25rem+env(safe-area-inset-top))] right-2 z-30 flex items-center gap-1 sm:right-4 lg:hidden print:hidden">
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          aria-haspopup="dialog"
          aria-label="Search"
          className="flex size-11 items-center justify-center text-ink transition-transform duration-(--duration-quick) ease-(--ease-out) active:scale-95"
        >
          <Icon name="search" size={20} />
        </button>
        <UserMenu user={user} size="sm" />
      </div>

      <div id="content" tabIndex={-1} className="pt-[env(safe-area-inset-top)] pb-[calc(var(--spacing-tabbar)+env(safe-area-inset-bottom))] outline-none lg:pt-0 lg:pb-0 print:!p-0">
        {demo && <DemoGuide demo={demo} />}
        {skeleton && (
          <div className="page-enter" data-dir={skeletonDir}>
            {skeleton}
          </div>
        )}
        {/* Kept mounted (state survives a cancelled navigation), hidden while the skeleton shows. */}
        <div className={skeleton ? "hidden" : "contents"}>
          {children}
        </div>
      </div>

      {/* Phone: tab bar */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 grid border-t border-rule bg-paper pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden"
        style={{ gridTemplateColumns: `repeat(${mobileNav.length + 1}, minmax(0, 1fr))` }}
      >
        <span
          aria-hidden
          className="pointer-events-none absolute -top-px left-0 flex h-0.5 justify-center transition-[transform,opacity] duration-(--duration-base) ease-(--ease-out)"
          style={{
            width: `${100 / (mobileNav.length + 1)}%`,
            transform: `translate3d(${tabSlot(Math.max(mobileActive, 0)) * 100}%, 0, 0)`,
            opacity: mobileActive < 0 ? 0 : 1,
          }}
        >
          <span className="h-full w-5 bg-signal" />
        </span>
        {mobileNav.map((item, i) => [
          i === CALL_SLOT && (
            <button
              key="log-call"
              type="button"
              onClick={() => openLogCall()}
              aria-label="Log a call"
              className="flex h-(--spacing-tabbar) items-center justify-center"
            >
              <span className="flex size-12 items-center justify-center rounded-full bg-ink text-paper transition-transform duration-(--duration-quick) ease-(--ease-out) active:scale-95">
                <Icon name="mic" size={22} />
              </span>
            </button>
          ),
          <Link
            key={item.href}
            href={item.href}
            aria-current={i === mobileActive ? "page" : undefined}
            className={`flex h-(--spacing-tabbar) flex-col items-center justify-center gap-1 text-[11px] tracking-[0.02em] transition-opacity duration-(--duration-quick) active:opacity-60 ${
              i === mobileActive ? "font-semibold text-ink" : "font-medium text-ink-3"
            }`}
          >
            <Icon name={item.icon} />
            {item.label}
          </Link>,
        ])}
      </nav>
    </div>
    </ToastProvider>
  );
}

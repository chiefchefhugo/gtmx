"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Hint } from "../ui/hint";
import { CommandPalette } from "../palette/command-palette";
import { Icon } from "../ui/icon";
import { NAV, navIndex } from "./nav";
import { UserMenu } from "./user-menu";
import { LogCallSheet } from "../calls/log-call-sheet";
import { openLogCall } from "../calls/launch";

type Badges = Partial<Record<string, { count: number; urgent?: boolean }>>;

/**
 * App shell (v2).
 * Desktop: sticky 64px top bar, numbered tabs with one red underline that slides between them.
 * Phone: four-tab bottom bar plus a voice button.
 * All movement is transform-only.
 */
export function AppShell({
  children,
  badges = {},
  user,
}: {
  children: ReactNode;
  badges?: Badges;
  user: { initials: string; name: string; meta: string };
}) {
  const pathname = usePathname();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const active = navIndex(pathname);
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
    <div className="relative min-h-dvh">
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
            aria-label="Search"
            className="flex h-9 w-48 items-center gap-2 border border-rule bg-warm px-3 text-[13px] text-ink-3 transition-colors duration-(--duration-quick) hover:border-ink"
          >
            <Icon name="search" size={14} />
            <span className="flex-1 text-left">Search</span>
            <kbd className="font-sans text-[11px]">⌘K</kbd>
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
      <div className="absolute top-[max(0.25rem,env(safe-area-inset-top))] right-2 z-30 sm:right-4 lg:hidden print:hidden">
        <UserMenu user={user} size="sm" />
      </div>

      <div className="pb-[calc(var(--spacing-tabbar)+env(safe-area-inset-bottom))] lg:pb-0 print:!pb-0">{children}</div>

      {/* Phone: search button */}
      <button
        type="button"
        onClick={() => setPaletteOpen(true)}
        aria-haspopup="dialog"
        aria-label="Search"
        className="fixed right-4 bottom-[calc(var(--spacing-tabbar)+env(safe-area-inset-bottom)+5.25rem)] z-30 flex size-11 items-center justify-center border border-ink bg-paper transition-transform duration-(--duration-quick) ease-(--ease-out) active:scale-95 lg:hidden print:hidden"
      >
        <Icon name="search" size={20} />
      </button>

      {/* Phone: voice button */}
      <Hint
        label="Log a call"
        side="top"
        className="fixed right-4 bottom-[calc(var(--spacing-tabbar)+env(safe-area-inset-bottom)+1rem)] z-30 inline-flex lg:hidden print:hidden"
      >
        <button
          type="button"
          onClick={() => openLogCall()}
          aria-label="Log a call"
          className="flex size-14 items-center justify-center rounded-full bg-ink text-paper ring-2 ring-paper transition-transform duration-(--duration-quick) ease-(--ease-out) active:scale-95"
        >
          <Icon name="mic" size={24} />
        </button>
      </Hint>

      {/* Phone: tab bar */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 grid border-t border-rule bg-paper pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden"
        style={{ gridTemplateColumns: `repeat(${mobileNav.length}, minmax(0, 1fr))` }}
      >
        <span
          aria-hidden
          className="pointer-events-none absolute -top-px left-0 flex h-0.5 justify-center transition-[transform,opacity] duration-(--duration-base) ease-(--ease-out)"
          style={{
            width: `${100 / mobileNav.length}%`,
            transform: `translate3d(${Math.max(mobileActive, 0) * 100}%, 0, 0)`,
            opacity: mobileActive < 0 ? 0 : 1,
          }}
        >
          <span className="h-full w-5 bg-signal" />
        </span>
        {mobileNav.map((item, i) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={i === mobileActive ? "page" : undefined}
            className={`flex h-(--spacing-tabbar) flex-col items-center justify-center gap-1 text-[11px] tracking-[0.02em] ${
              i === mobileActive ? "font-semibold text-ink" : "font-medium text-ink-3"
            }`}
          >
            <Icon name={item.icon} />
            {item.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Hint } from "../ui/hint";
import { Icon } from "../ui/icon";
import { NAV, navIndex } from "./nav";

type Badges = Partial<Record<string, { count: number; urgent?: boolean }>>;

/**
 * App shell.
 * Desktop (lg+): fixed side rail with wordmark, sections and the user.
 * Phone: four-tab bottom bar plus a hold-to-talk voice button above it.
 * The active marker is one red bar that slides between items (transform only).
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
  const active = navIndex(pathname);
  const mobileNav = NAV.filter((n) => n.mobile);
  const mobileActive = mobileNav.findIndex((n) => n === NAV[active]);

  return (
    <div className="min-h-dvh lg:pl-(--spacing-rail)">
      {/* Desktop rail */}
      <nav
        aria-label="Main"
        className="fixed inset-y-0 left-0 z-30 hidden w-(--spacing-rail) flex-col border-r border-rule px-4 py-7 lg:flex"
      >
        <Link href="/" className="flex items-center gap-2.5 px-3 pb-7" aria-label="GTMx home">
          <span aria-hidden className="size-3.5 bg-signal" />
          <span className="font-display text-xl font-bold tracking-[-0.02em]">GTMx</span>
        </Link>

        <div className="relative flex flex-col">
          {/* Sliding active marker */}
          <span
            aria-hidden
            className="pointer-events-none absolute left-0 top-0 h-10 w-full border-l-2 border-signal bg-wash transition-[transform,opacity] duration-(--duration-base) ease-(--ease-out)"
            style={{
              transform: `translate3d(0, ${Math.max(active, 0) * 2.5}rem, 0)`,
              opacity: active < 0 ? 0 : 1,
            }}
          />
          {NAV.map((item, i) => {
            const badge = badges[item.href];
            const isActive = i === active;
            return (
              <Hint key={item.href} label={item.hint} side="right" className="relative flex w-full">
                <Link
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`relative flex h-10 w-full items-center justify-between px-3 transition-colors duration-(--duration-quick) ${
                    isActive ? "font-semibold text-ink" : "text-ink-2 hover:bg-hover hover:text-ink"
                  }`}
                >
                  {item.label}
                  {badge && badge.count > 0 && (
                    <span className={`tabular ${badge.urgent ? "text-signal" : "text-ink-3"}`}>{badge.count}</span>
                  )}
                </Link>
              </Hint>
            );
          })}
        </div>

        <div className="mt-auto flex items-center gap-2.5 border-t border-rule p-3">
          <span className="flex size-8 items-center justify-center rounded-full bg-ink text-small font-semibold text-paper">
            {user.initials}
          </span>
          <span className="flex flex-col">
            <span className="font-semibold">{user.name}</span>
            <span className="text-small text-ink-3">{user.meta}</span>
          </span>
        </div>
      </nav>

      <div className="pb-[calc(var(--spacing-tabbar)+env(safe-area-inset-bottom))] lg:pb-0">{children}</div>

      {/* Phone: voice button */}
      <Hint label="Hold to talk" side="top" className="fixed inline-flex right-4 bottom-[calc(var(--spacing-tabbar)+env(safe-area-inset-bottom)+1rem)] z-30 lg:hidden">
        <button
          type="button"
          aria-label="Voice note"
          className="flex size-14 items-center justify-center rounded-full bg-ink text-paper transition-transform duration-(--duration-quick) ease-(--ease-out) active:scale-95"
        >
          <Icon name="mic" size={24} />
        </button>
      </Hint>

      {/* Phone: tab bar */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 grid border-t border-rule bg-paper pb-[env(safe-area-inset-bottom)] lg:hidden"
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

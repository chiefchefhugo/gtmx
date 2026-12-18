"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Hint } from "../ui/hint";

/** Avatar menu (m365 stream): Settings and Sign out. Popover is the one place a shadow is allowed. */
export function UserMenu({ user, size = "md" }: { user: { initials: string; name: string; meta: string }; size?: "md" | "sm" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const pathname = usePathname();

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function signOut() {
    await fetch("/api/auth/signout", { method: "POST" }).catch(() => null);
    // quality stream: drop the offline copy of Today on sign-out.
    await window.caches?.delete("gtmx-pages").catch(() => null);
    window.location.assign("/signin");
  }

  return (
    <div ref={ref} className="relative">
      <Hint label="Settings and sign out" side="bottom">
      <button
        type="button"
        aria-label={`Account menu for ${user.name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className="flex size-11 items-center justify-center"
      >
        <span
          className={`flex items-center justify-center rounded-full bg-ink font-semibold text-paper transition-transform duration-(--duration-quick) ease-(--ease-out) active:scale-95 ${
            size === "sm" ? "size-7 text-[10px]" : "size-8 text-[11px]"
          }`}
        >
          {user.initials}
        </span>
      </button>
      </Hint>
      <div
        id={id}
        role="menu"
        className={`absolute top-full right-0 z-50 mt-1 w-56 border border-rule bg-paper shadow-[0_8px_24px_rgba(10,10,10,0.08)] transition-[opacity,transform] duration-(--duration-quick) ease-(--ease-out) ${
          open ? "visible translate-y-0 opacity-100" : "invisible -translate-y-1 opacity-0"
        }`}
      >
        <div className="border-b border-rule px-4 py-3">
          <div className="font-semibold">{user.name}</div>
          <div className="text-small text-ink-3">{user.meta}</div>
        </div>
        <Link role="menuitem" href="/settings" className="flex h-11 items-center px-4 hover:bg-wash">
          Settings
        </Link>
        <button role="menuitem" type="button" onClick={signOut} className="flex h-11 w-full items-center px-4 text-left hover:bg-wash">
          Sign out
        </button>
      </div>
    </div>
  );
}

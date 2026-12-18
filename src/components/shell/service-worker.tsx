"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const SAVED_KEY = "gtmx.today.savedAt";
const time = new Intl.DateTimeFormat("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" });

/**
 * Installable app plumbing (quality stream).
 * Registers /sw.js in production builds, and shows an offline bar when the connection drops.
 * While offline the page is read-only: buttons and fields under #content are disabled by CSS
 * (html[data-offline], see globals.css); links still work and fall back to the offline page.
 */
export function ServiceWorker() {
  const pathname = usePathname();
  const [offline, setOffline] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const register = () => navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => null);
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }, []);

  useEffect(() => {
    const sync = () => {
      const off = !navigator.onLine;
      setOffline(off);
      document.documentElement.toggleAttribute("data-offline", off);
      try {
        setSavedAt(localStorage.getItem(SAVED_KEY));
      } catch {
        /* storage unavailable */
      }
    };
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  // Remember when Today last loaded online: that is the copy the service worker serves offline.
  useEffect(() => {
    if (pathname !== "/" || !navigator.onLine) return;
    try {
      localStorage.setItem(SAVED_KEY, new Date().toISOString());
    } catch {
      /* storage unavailable */
    }
  }, [pathname]);

  if (!offline) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-0 top-0 z-[75] flex min-h-10 items-center justify-center gap-2 bg-ink px-4 pt-[env(safe-area-inset-top)] text-small font-medium text-paper print:hidden"
    >
      <span aria-hidden className="size-1.5 bg-signal-on-ink" />
      <span>
        You&rsquo;re offline.{" "}
        {pathname === "/" && savedAt ? `Today as of ${time.format(new Date(savedAt))}, read only.` : "Read only until you reconnect."}
      </span>
    </div>
  );
}

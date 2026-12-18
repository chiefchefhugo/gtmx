"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/**
 * Hint: a two-to-four word explanation.
 * Desktop: appears after 300ms hover or on keyboard focus.
 * Touch: appears on long press (450ms) and hides on release.
 * Animates opacity and transform only. The bubble is only in the DOM while
 * shown, so hidden hints near the edge never widen the page on a phone.
 */
export function Hint({
  label,
  children,
  side = "top",
  className,
}: {
  label: string;
  children: ReactNode;
  side?: "top" | "bottom" | "right";
  /** Replaces the default "relative inline-flex": include a position and display. */
  className?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const timer = useRef<number | null>(null);

  // Mount, then fade in on the next frame; fade out, then unmount.
  useEffect(() => {
    if (open) {
      setMounted(true);
      const raf = requestAnimationFrame(() =>
        requestAnimationFrame(() => setVisible(true)),
      );
      return () => cancelAnimationFrame(raf);
    }
    setVisible(false);
    const t = window.setTimeout(() => setMounted(false), 200);
    return () => window.clearTimeout(t);
  }, [open]);

  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  const openAfter = (ms: number) => {
    clear();
    timer.current = window.setTimeout(() => setOpen(true), ms);
  };
  const close = () => {
    clear();
    setOpen(false);
  };

  useEffect(() => clear, []);

  const position =
    side === "top"
      ? "bottom-full left-1/2 mb-2 -translate-x-1/2"
      : side === "bottom"
        ? "top-full left-1/2 mt-2 -translate-x-1/2"
        : "left-full top-1/2 ml-2 -translate-y-1/2";
  const offset =
    side === "top"
      ? "translate-y-1"
      : side === "bottom"
        ? "-translate-y-1"
        : "-translate-x-1";

  return (
    <span
      className={className || "relative inline-flex"}
      aria-describedby={open ? id : undefined}
      onPointerEnter={(e) => e.pointerType === "mouse" && openAfter(300)}
      onPointerLeave={(e) => e.pointerType === "mouse" && close()}
      onPointerDown={(e) =>
        e.pointerType === "mouse" ? close() : openAfter(450)
      }
      onPointerUp={(e) => e.pointerType !== "mouse" && close()}
      onPointerCancel={close}
      onFocus={(e) =>
        (e.target as HTMLElement).matches(":focus-visible") && setOpen(true)
      }
      onBlur={close}
      onContextMenu={(e) => open && e.preventDefault()}
    >
      {children}
      {mounted && (
        <span
          id={id}
          role="tooltip"
          className={`pointer-events-none absolute z-50 whitespace-nowrap bg-ink px-2 py-1 text-small font-medium text-paper transition-[opacity,transform] duration-(--duration-quick) ease-(--ease-out) ${position} ${
            visible ? "opacity-100" : `opacity-0 ${offset}`
          }`}
        >
          {label}
        </span>
      )}
    </span>
  );
}

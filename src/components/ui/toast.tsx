"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

/**
 * Toasts (quality stream). One at a time, ink on paper: bottom centre on desktop; on phones bottom
 * left above the tab bar, clear of the floating search and voice buttons.
 * Saves confirm here; reversible actions (done, snooze) carry an Undo for a few seconds.
 * Announced politely; Undo is a real button and keeps the toast open while hovered or focused.
 */
export type ToastInput = { message: string; action?: { label: string; run: () => void | Promise<void> }; duration?: number };
type Toast = ToastInput & { id: number };

const Ctx = createContext<(t: ToastInput) => void>(() => {});

export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const [shown, setShown] = useState(false);
  const timer = useRef<number | null>(null);
  const held = useRef(false);
  const seq = useRef(0);

  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  const hide = useCallback(() => {
    clear();
    setShown(false);
  }, []);
  const arm = useCallback(
    (ms: number) => {
      clear();
      timer.current = window.setTimeout(() => !held.current && hide(), ms);
    },
    [hide],
  );

  const show = useCallback(
    (t: ToastInput) => {
      seq.current += 1;
      setToast({ ...t, id: seq.current });
      setShown(true);
      arm(t.duration ?? (t.action ? 6000 : 2800));
    },
    [arm],
  );

  useEffect(() => clear, []);

  const hold = (on: boolean) => {
    held.current = on;
    if (!on && toast) arm(2000);
  };

  const value = useMemo(() => show, [show]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className={`fixed z-[70] flex items-center gap-4 bg-ink py-1.5 pr-1.5 pl-4 text-small font-medium text-paper transition-[opacity,translate] duration-(--duration-base) ease-(--ease-out) max-lg:bottom-[calc(var(--spacing-tabbar)+env(safe-area-inset-bottom)+1.25rem)] max-lg:left-4 max-lg:max-w-[calc(100vw-6.5rem)] lg:bottom-8 lg:left-1/2 lg:max-w-[40rem] lg:-translate-x-1/2 print:hidden ${
          shown ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-2 opacity-0"
        }`}
        onPointerEnter={() => hold(true)}
        onPointerLeave={() => hold(false)}
        onFocus={() => hold(true)}
        onBlur={() => hold(false)}
      >
        {toast && (
          <>
            <span className={`min-w-0 truncate ${toast.action ? "" : "py-2 pr-2.5"}`}>{toast.message}</span>
            {toast.action && shown && (
              <button
                type="button"
                onClick={async () => {
                  const run = toast.action!.run;
                  hide();
                  await run();
                }}
                className="inline-flex h-9 shrink-0 items-center px-3 font-semibold text-signal-on-ink underline-offset-4 transition-colors duration-(--duration-quick) hover:underline active:opacity-70"
              >
                {toast.action.label}
              </button>
            )}
          </>
        )}
      </div>
    </Ctx.Provider>
  );
}

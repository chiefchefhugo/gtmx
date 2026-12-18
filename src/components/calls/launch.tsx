"use client";

import type { ReactNode } from "react";

export type LogCallDetail = { accountId?: string; accountName?: string; contactId?: string };
export const LOG_CALL_EVENT = "gtmx:log-call";

/** Opens the Log call sheet (mounted once in the app shell) from anywhere. */
export function openLogCall(detail: LogCallDetail = {}) {
  window.dispatchEvent(new CustomEvent<LogCallDetail>(LOG_CALL_EVENT, { detail }));
}

export function LogCallButton({
  accountId,
  accountName,
  contactId,
  className = "",
  children = "Log call",
}: LogCallDetail & { className?: string; children?: ReactNode }) {
  return (
    <button
      type="button"
      onClick={() => openLogCall({ accountId, accountName, contactId })}
      className={`inline-flex h-11 items-center justify-center gap-2 px-4 text-body font-semibold select-none border border-ink text-ink transition-[transform,background-color,color] duration-(--duration-quick) ease-(--ease-out) hover:bg-ink hover:text-paper active:scale-[0.98] ${className}`}
    >
      {children}
    </button>
  );
}

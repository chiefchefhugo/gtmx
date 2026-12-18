import Link from "next/link";
import type { CSSProperties } from "react";
import { angleLabel } from "@/server/drafting/constants";
import type { DraftListRow } from "./types";

const CHANNEL: Record<string, string> = { email: "Email", linkedin: "LinkedIn", call: "Call" };

const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" });
const dayFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short" });

function when(iso: string, now: Date) {
  const d = new Date(iso);
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay ? timeFmt.format(d) : dayFmt.format(d);
}

/** Quiet one-line gate summary: "unique · grounded" or the first thing to fix. */
export function qualityWord(q: DraftListRow["quality"]): { text: string; bad: boolean } {
  if (!q) return { text: "Not checked", bad: false };
  if (!q.unique) return { text: "Repeats a sent opening", bad: true };
  if (!q.grounded) return { text: "No fact up top", bad: true };
  if (!q.clean) return { text: "Cliché", bad: true };
  return { text: `${q.words} words`, bad: false };
}

/**
 * Ledger rows: number, who and where, the subject with the first line under it,
 * channel and language, and when. Whole row is the link.
 */
export function DraftLedger({ rows, now, sent = false }: { rows: DraftListRow[]; now: Date; sent?: boolean }) {
  return (
    <ol className="stagger">
      {rows.map((r, i) => {
        const q = qualityWord(r.quality);
        return (
          <li key={r.id} style={{ "--i": i } as CSSProperties}>
            <Link
              href={`/drafts/${r.id}`}
              className="row-mark grid grid-cols-[1.75rem_minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1 border-b border-rule px-3 py-4 sm:grid-cols-[1.75rem_minmax(0,14rem)_minmax(0,1fr)_7rem_5rem]"
            >
              <span className="pt-0.5 text-[11px] text-ink-3 tabular">{String(i + 1).padStart(2, "0")}</span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-semibold">{r.contactName ?? "Unknown"}</span>
                <span className="truncate text-small text-ink-3">{r.accountName}</span>
              </span>
              <span className="col-start-2 flex min-w-0 flex-col gap-0.5 sm:col-start-auto">
                <span className={`truncate ${sent ? "text-ink-2" : "font-medium"}`}>{r.subject || (r.channel === "email" ? "(no subject)" : CHANNEL[r.channel])}</span>
                <span className="line-clamp-1 text-small text-ink-3">{r.preview}</span>
              </span>
              <span className="col-start-2 row-start-3 flex flex-wrap items-center gap-x-2 text-[11px] font-semibold tracking-[0.08em] text-ink-3 uppercase sm:col-start-auto sm:row-start-auto sm:flex-col sm:items-start sm:gap-0.5 sm:pt-0.5">
                <span>
                  {CHANNEL[r.channel] ?? r.channel} · {r.language.toUpperCase()}
                </span>
                <span className="font-medium tracking-normal normal-case">
                  {sent ? angleLabel(r.angle) : q.bad ? (
                    <span className="inline-flex items-center gap-1.5 text-ink">
                      <span aria-hidden className="size-1.5 bg-signal" />
                      {q.text}
                    </span>
                  ) : (
                    q.text
                  )}
                </span>
              </span>
              <span className="col-start-3 row-start-1 pt-0.5 text-right text-small text-ink-3 tabular sm:col-start-auto sm:row-start-auto">
                <time dateTime={sent ? (r.sentAt ?? r.updatedAt) : r.updatedAt}>{when(sent ? (r.sentAt ?? r.updatedAt) : r.updatedAt, now)}</time>
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

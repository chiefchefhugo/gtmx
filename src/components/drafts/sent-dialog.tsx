"use client";

import { useEffect, useRef, useState } from "react";
import { FOLLOW_UP_PRESETS, parseFollowUp, presetDate, type FollowUpPreset } from "@/server/drafting/followup";
import { Button } from "../ui/button";

const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric" });
export const prettyDate = (iso: string) => fmt.format(new Date(`${iso}T00:00:00Z`));

type Choice = FollowUpPreset | "custom" | "none";

/**
 * Mark as sent: the human already sent it from Outlook, LinkedIn or the phone.
 * One step: pick when to follow up (default from the voice profile's rhythm, +1 week), confirm.
 */
export function SentDialog({
  open,
  who,
  channel,
  defaultDays = 7,
  onClose,
  onConfirm,
}: {
  open: boolean;
  who: string;
  channel: string;
  /** The voice profile's follow-up rhythm in days (+1 week when unknown). */
  defaultDays?: number;
  onClose: () => void;
  onConfirm: (followUp: string | null) => Promise<void>;
}) {
  const preset = FOLLOW_UP_PRESETS.find((p) => p.days === defaultDays)?.id;
  const defaultChoice: Choice = preset ?? "custom";
  const defaultCustom = preset ? "" : `${defaultDays} days`;
  const [choice, setChoice] = useState<Choice>(defaultChoice);
  const [custom, setCustom] = useState(defaultCustom);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const parsed = choice === "custom" ? parseFollowUp(custom) : null;
  const date = choice === "none" ? null : choice === "custom" ? parsed : presetDate(choice);

  useEffect(() => {
    if (open) ref.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, [open]);

  const verb = channel === "call" ? "Log the call" : channel === "linkedin" ? "Mark the LinkedIn note sent" : "Mark as sent";

  return (
    <div
      aria-hidden={!open}
      inert={!open}
      className={`fixed inset-0 z-[60] flex items-end justify-center transition-opacity duration-(--duration-base) sm:items-center ${open ? "opacity-100" : "pointer-events-none opacity-0"}`}
    >
      <button type="button" aria-label="Close" tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-ink/25" />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sent-title"
        onKeyDown={(e) => e.key === "Escape" && onClose()}
        className={`relative flex w-full max-w-md flex-col gap-5 bg-paper p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-[0_16px_48px_rgba(0,0,0,0.16)] transition-transform duration-(--duration-base) ease-(--ease-out) sm:p-8 ${open ? "translate-y-0" : "translate-y-6"}`}
      >
        <div className="flex flex-col gap-1">
          <span className="micro">{verb}</span>
          <h2 id="sent-title" className="font-display text-[1.625rem] leading-tight font-semibold tracking-[-0.025em]">
            Logged to {who}. Follow up when?
          </h2>
          <p className="text-small text-ink-3">GTMx records it on the timeline and avoids repeating this opening next time. You send it yourself.</p>
        </div>
        <div role="radiogroup" aria-label="Follow up" className="grid grid-cols-3 gap-px border border-ink bg-ink">
          {FOLLOW_UP_PRESETS.map((p, i) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={choice === p.id}
              data-autofocus={(preset ? p.id === preset : i === 1) ? true : undefined}
              onClick={() => setChoice(p.id)}
              className={`h-11 text-small font-semibold ${choice === p.id ? "bg-ink text-paper" : "bg-paper text-ink-2 hover:bg-wash"}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="micro">Or a date</span>
          <input
            value={custom}
            onChange={(e) => {
              setCustom(e.target.value);
              setChoice(e.target.value ? "custom" : (preset ?? "1w"));
            }}
            placeholder="Jan 2027, 15 March, 3 weeks"
            className="h-11 border border-line px-3 outline-none placeholder:text-ink-3 focus:border-ink"
          />
        </label>
        <div className="flex items-center justify-between gap-3 text-small">
          <span className="text-ink-2 tabular" aria-live="polite">
            {!open ? "" : choice === "none" ? "No follow-up" : date ? `Follow-up on ${prettyDate(date)}` : custom ? "Not a future date" : ""}
          </span>
          <button type="button" onClick={() => {
              if (choice !== "none") return setChoice("none");
              setChoice(defaultChoice);
              setCustom(defaultCustom);
            }} className="text-ink-3 underline underline-offset-4 hover:text-ink">
            {choice === "none" ? "Add follow-up" : "No follow-up"}
          </button>
        </div>
        <div className="flex gap-3">
          <Button variant="quiet" onClick={onClose} className="flex-1">
            Cancel
          </Button>
          <Button
            variant="primary"
            className="flex-[2]"
            disabled={busy || (choice === "custom" && !parsed)}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm(date);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Logging…" : verb}
          </Button>
        </div>
      </div>
    </div>
  );
}

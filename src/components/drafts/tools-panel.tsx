"use client";

import { useEffect, useState } from "react";
import { ANGLES, CHANNELS, type DraftChannel, type DraftLanguage } from "@/server/drafting/constants";
import { Button } from "../ui/button";
import { Hint } from "../ui/hint";
import { Icon } from "../ui/icon";
import type { ComposeContext } from "./types";
import { useDictation } from "./use-dictation";

export type ToolsState = {
  channel: DraftChannel;
  language: DraftLanguage;
  angle: string;
  steer: string;
};

type Person = { name: string; email: string; role?: string | null };

function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string; hint?: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid border border-ink" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => {
        const on = o.id === value;
        const btn = (
          <button
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.id)}
            className={`h-11 w-full px-2 text-small font-semibold transition-colors duration-(--duration-quick) ${on ? "bg-ink text-paper" : "text-ink-2 hover:bg-wash hover:text-ink"}`}
          >
            {o.label}
          </button>
        );
        return o.hint ? (
          <Hint key={o.id} label={o.hint} className="relative flex">
            {btn}
          </Hint>
        ) : (
          <span key={o.id} className="flex">
            {btn}
          </span>
        );
      })}
    </div>
  );
}

/**
 * Right edge of the Letter (and the phone bottom sheet): channel, language,
 * angle, steer with dictation, meeting slots, regenerate.
 */
export function ToolsPanel({
  state,
  onChange,
  onRegenerate,
  generating,
  pending,
  ctx,
  slots,
  onSlots,
  onInsertSlots,
  disabled,
}: {
  state: ToolsState;
  onChange: (patch: Partial<ToolsState>) => void;
  onRegenerate: () => void;
  generating: boolean;
  /** Settings changed since the current version. */
  pending: boolean;
  ctx: ComposeContext;
  slots: string[];
  onSlots: (s: string[]) => void;
  onInsertSlots: (labels: string[]) => void;
  disabled?: boolean;
}) {
  const dict = useDictation(state.language, (t) => onChange({ steer: state.steer ? `${state.steer.trim()} ${t}` : t }));

  return (
    <div className="flex flex-col gap-7">
      <section className="flex flex-col gap-2">
        <span className="micro">Channel</span>
        <Segmented label="Channel" value={state.channel} options={CHANNELS.map((c) => ({ id: c.id, label: c.id === "linkedin" ? "LinkedIn" : c.id === "call" ? "Call" : "Email", hint: c.hint }))} onChange={(v) => onChange({ channel: v })} />
      </section>

      <section className="flex flex-col gap-2">
        <span className="micro">Language</span>
        <Segmented
          label="Language"
          value={state.language}
          options={[
            { id: "en", label: "English" },
            { id: "fi", label: "Suomi" },
          ]}
          onChange={(v) => onChange({ language: v })}
        />
      </section>

      <section className="flex flex-col gap-1">
        <span className="micro pb-1">Angle</span>
        <div role="radiogroup" aria-label="Angle" className="flex flex-col">
          {ANGLES.map((a) => {
            const on = a.id === state.angle;
            return (
              <button
                key={a.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => onChange({ angle: a.id })}
                className={`row-mark flex min-h-11 items-center justify-between gap-3 border-b border-rule px-3 text-left ${on ? "font-semibold text-ink" : "text-ink-2"}`}
              >
                <span>{a.label}</span>
                <span className={`text-[11px] ${on ? "text-ink" : "text-ink-3"}`}>{on ? "●" : a.hint}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <label htmlFor="steer" className="micro">
          Steer
        </label>
        <div className="relative">
          <textarea
            id="steer"
            value={state.steer}
            onChange={(e) => onChange({ steer: e.target.value })}
            rows={3}
            maxLength={1000}
            placeholder={state.language === "fi" ? "Esim. mainitse Puolan yksikkö" : "e.g. mention the Polish entity, keep it shorter"}
            className="w-full resize-none border border-line bg-paper px-3 py-2.5 pr-12 text-body outline-none transition-colors duration-(--duration-quick) placeholder:text-ink-3 focus:border-ink"
          />
          {dict.supported && (
            <Hint label={dict.listening ? "Listening, tap to stop" : "Dictate the steer"} className="absolute top-1 right-1 inline-flex">
              <button
                type="button"
                aria-label={dict.listening ? "Stop dictation" : "Dictate"}
                aria-pressed={dict.listening}
                onClick={dict.listening ? dict.stop : dict.start}
                className={`flex size-11 items-center justify-center transition-colors duration-(--duration-quick) ${dict.listening ? "bg-ink text-paper" : "text-ink-2 hover:text-ink"}`}
              >
                <Icon name="mic" size={18} />
              </button>
            </Hint>
          )}
        </div>
      </section>

      <SlotPicker ctx={ctx} language={state.language} slots={slots} onSlots={onSlots} onInsert={onInsertSlots} />

      <div className="flex flex-col gap-1.5">
        <Button variant={pending ? "primary" : "secondary"} onClick={onRegenerate} disabled={generating || disabled} className="w-full">
          {generating ? "Writing…" : pending ? "Regenerate with changes" : "Regenerate"}
          <kbd className="font-sans text-[11px] font-medium opacity-70 max-lg:hidden">⌘↵</kbd>
        </Button>
        <span className="text-center text-[11px] text-ink-3">Earlier versions are kept above the letter.</span>
      </div>
    </div>
  );
}

function SlotPicker({ ctx, language, slots, onSlots, onInsert }: { ctx: ComposeContext; language: DraftLanguage; slots: string[]; onSlots: (s: string[]) => void; onInsert: (labels: string[]) => void }) {
  const owner = ctx.colleagues.find((c) => c.isOwner);
  const [people, setPeople] = useState<Person[]>(owner ? [owner] : []);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Person[]>([]);
  const [found, setFound] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const ctl = new AbortController();
    const t = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/directory?q=${encodeURIComponent(term)}`, { signal: ctl.signal });
        const rows = (await res.json()) as { displayName: string; email: string; jobTitle?: string }[];
        setHits(Array.isArray(rows) ? rows.map((r) => ({ name: r.displayName, email: r.email, role: r.jobTitle })) : []);
      } catch {
        /* aborted */
      }
    }, 200);
    return () => {
      ctl.abort();
      window.clearTimeout(t);
    };
  }, [q]);

  const quick = ctx.colleagues.filter((c) => !people.some((p) => p.email === c.email)).slice(0, 4);
  const add = (p: Person) => {
    if (!people.some((x) => x.email === p.email)) setPeople([...people, p]);
    setQ("");
    setHits([]);
  };

  async function find() {
    setBusy(true);
    setError(null);
    try {
      const emails = people.length ? people.map((p) => p.email) : ctx.me ? [ctx.me.email] : [];
      const res = await fetch("/api/slots", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ emails, language, timeZone: "Europe/Helsinki", days: 10, max: 3 }),
      });
      if (!res.ok) throw new Error();
      const data = (await res.json()) as { slots: { label: string }[] };
      setFound(data.slots.map((s) => s.label));
      onSlots(data.slots.map((s) => s.label));
      if (!data.slots.length) setError("No shared free time in the next two weeks.");
    } catch {
      setError("Could not read calendars.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-2">
      <span className="micro">Meeting slots</span>
      <div className="flex flex-wrap gap-1.5">
        {people.map((p) => (
          <button
            key={p.email}
            type="button"
            onClick={() => setPeople(people.filter((x) => x.email !== p.email))}
            className="inline-flex h-8 items-center gap-1.5 border border-ink px-2 text-small font-medium hover:bg-wash"
            aria-label={`Remove ${p.name}`}
          >
            {p.name}
            <span aria-hidden className="text-ink-3">×</span>
          </button>
        ))}
        {quick.map((c) => (
          <button key={c.email} type="button" onClick={() => add(c)} className="inline-flex h-8 items-center border border-line px-2 text-small text-ink-2 hover:border-ink hover:text-ink">
            + {c.name.split(" ")[0]}
            {c.isOwner ? " (owner)" : ""}
          </button>
        ))}
      </div>
      <div className="relative">
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            if (e.target.value.trim().length < 2) setHits([]);
          }}
          placeholder="Add a colleague"
          aria-label="Search the company directory"
          className="h-11 w-full border border-line bg-paper px-3 text-body outline-none placeholder:text-ink-3 focus:border-ink"
        />
        {hits.length > 0 && (
          <ul className="absolute inset-x-0 top-full z-20 border border-ink border-t-0 bg-paper shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
            {hits.slice(0, 5).map((h) => (
              <li key={h.email}>
                <button type="button" onClick={() => add(h)} className="flex min-h-11 w-full flex-col items-start px-3 py-1.5 text-left hover:bg-hover">
                  <span className="font-medium">{h.name}</span>
                  <span className="text-[11px] text-ink-3">{h.role ?? h.email}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <button type="button" onClick={find} disabled={busy} className="flex min-h-11 items-center self-start font-semibold underline decoration-line underline-offset-4 hover:decoration-ink disabled:opacity-40">
        {busy ? "Checking calendars…" : found.length ? "Find other times" : `Find free times${people.length ? ` with ${people.map((p) => p.name.split(" ")[0]).join(", ")}` : ""}`}
      </button>
      {error && <span className="text-small text-ink-3">{error}</span>}
      {found.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <ul className="flex flex-col">
            {found.map((s) => {
              const on = slots.includes(s);
              return (
                <li key={s}>
                  <label className="flex min-h-10 cursor-pointer items-center gap-2.5 border-b border-rule text-small">
                    <input type="checkbox" checked={on} onChange={() => onSlots(on ? slots.filter((x) => x !== s) : [...slots, s])} className="size-4 accent-ink" />
                    <span className="tabular">{s}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          <div className="flex gap-2">
            <Button variant="secondary" className="h-9 flex-1 text-small" disabled={!slots.length} onClick={() => onInsert(slots)}>
              Insert in letter
            </Button>
          </div>
          <span className="text-[11px] text-ink-3">Ticked times are also used on the next regenerate.</span>
        </div>
      )}
    </section>
  );
}

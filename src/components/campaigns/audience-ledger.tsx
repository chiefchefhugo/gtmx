"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { countryLabel, EXCLUSION_LABELS, type AudiencePreview, type AudienceRow, type AudienceSpec, type ExclusionCode } from "@/server/campaigns/constants";
import { ANGLES } from "@/server/drafting/constants";
import { Button } from "../ui/button";
import { useToast } from "../ui/toast";

const date = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });

/** Effective state of one row given the seller's overrides. */
function stateOf(r: AudienceRow, o: boolean | undefined): "in" | "out" | "added" | "removed" {
  if (!r.exclusion) return o === false ? "removed" : "in";
  return o === true && r.exclusion.overridable && r.contactId ? "added" : "out";
}

/**
 * The audience before anything is written: who is in, the best person at each account and why now;
 * who is left out and by which rule. Soft rules can be overridden row by row; hard ones cannot.
 */
export function AudienceLedger({ preview, spec }: { preview: AudiencePreview; spec: AudienceSpec }) {
  const router = useRouter();
  const toast = useToast();
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [name, setName] = useState(preview.name);
  const [angle, setAngle] = useState(preview.driver ? "driver" : "auto");
  const [steer, setSteer] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);

  const inRows = preview.rows.filter((r) => !r.exclusion);
  const outRows = preview.rows.filter((r) => r.exclusion);
  const count = useMemo(() => preview.rows.filter((r) => ["in", "added"].includes(stateOf(r, overrides[r.accountId]))).length, [preview.rows, overrides]);
  const changed = Object.keys(overrides).length;
  const reasons = Object.entries(preview.counts.byReason).sort((a, b) => b[1] - a[1]) as [ExclusionCode, number][];

  const toggle = (id: string, v: boolean | undefined) =>
    setOverrides((o) => {
      const n = { ...o };
      if (v === undefined) delete n[id];
      else n[id] = v;
      return n;
    });

  async function start() {
    setBusy(true);
    try {
      const res = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ spec, name, angle, steer: steer.trim() || null, overrides }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not start the campaign");
      router.push(`/campaigns/${data.campaign.id}`);
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : "Could not start the campaign" });
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-10 pb-24 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-14 lg:pb-0">
      <div className="flex min-w-0 flex-col gap-10">
        {/* Counts: the signature numeral */}
        <section aria-label="Audience" className="flex flex-col gap-4 border-t border-ink pt-5">
          <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
            <span className="font-display text-[5.5rem] leading-[0.8] font-semibold tracking-[-0.05em] tabular sm:text-[8rem]" aria-live="polite">
              {count}
            </span>
            <span className="flex flex-col gap-1 pb-1">
              <span className="font-display text-[1.5rem] leading-none font-semibold tracking-[-0.02em]">{count === 1 ? "person to write to" : "people to write to"}</span>
              <span className="text-small text-ink-3 tabular">
                {preview.counts.accounts} accounts · {preview.counts.people} people on file · {preview.counts.excluded} left out
                {changed > 0 && ` · ${changed} changed by you`}
              </span>
            </span>
          </div>
          {preview.driver && (
            <p className="max-w-2xl text-ink-2">
              {preview.driver.label}. {preview.driver.name}
              {preview.driver.date ? ` on ${date.format(new Date(preview.driver.date))}${preview.driver.daysAway !== null ? `, ${preview.driver.daysAway} days away` : ""}.` : ", ongoing."} One message each, written when you open it.
            </p>
          )}
          {reasons.length > 0 && (
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-small text-ink-3">
              <span className="font-semibold text-ink-2">Left out</span>
              {reasons.map(([code, n]) => (
                <span key={code} className="tabular">
                  {EXCLUSION_LABELS[code]} {n}
                </span>
              ))}
            </p>
          )}
          {preview.capped && <p className="text-small text-ink-2">The audience is cut at 500 accounts. Narrow it to reach the rest in a second campaign.</p>}
        </section>

        <section aria-labelledby="in-list" className="flex flex-col">
          <div className="flex items-baseline justify-between border-b border-ink pb-3">
            <h2 id="in-list" className="font-display text-[1.375rem] font-semibold tracking-[-0.02em]">
              In the campaign
            </h2>
            <span className="text-small text-ink-3">Best person by score · why now</span>
          </div>
          {inRows.length === 0 ? (
            <p className="py-4 text-small text-ink-3">Nobody here can be written to right now. Include a row below or widen the audience.</p>
          ) : (
            <ol>
              {inRows.map((r, i) => (
                <Row key={r.accountId} r={r} n={i + 1} state={stateOf(r, overrides[r.accountId])} onToggle={toggle} />
              ))}
            </ol>
          )}
        </section>

        {outRows.length > 0 && (
          <section aria-labelledby="out-list" className="flex flex-col">
            <div className="flex items-baseline justify-between border-b border-ink pb-3">
              <h2 id="out-list" className="font-display text-[1.375rem] font-semibold tracking-[-0.02em]">
                Left out
              </h2>
              <span className="text-small text-ink-3">Include a row when you know better</span>
            </div>
            <ol>
              {outRows.map((r) => (
                <Row key={r.accountId} r={r} state={stateOf(r, overrides[r.accountId])} onToggle={toggle} />
              ))}
            </ol>
          </section>
        )}
      </div>

      {/* Settings and start */}
      <aside aria-label="Campaign settings" className="flex flex-col gap-5 lg:sticky lg:top-24 lg:self-start max-lg:order-first max-lg:gap-0">
        {/* Phone: one line with the angle and steer; the fields open on demand. */}
        <div className="flex items-center justify-between gap-3 border-y border-rule py-1 lg:hidden">
          <span className="min-w-0 truncate text-small text-ink-2">
            {ANGLES.find((a) => a.id === angle)?.label ?? "Best fit"} · {steer.trim() ? "Steered" : "No steer"}
          </span>
          <button type="button" onClick={() => setEditing((v) => !v)} aria-expanded={editing} className="h-11 shrink-0 px-2 text-small font-semibold">
            {editing ? "Close" : "Name, angle, steer"}
          </button>
        </div>
        <div className={`flex flex-col gap-5 ${editing ? "" : "max-lg:hidden"}`}>
        <label className="flex flex-col gap-1.5">
          <span className="micro">Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className="h-11 border border-line bg-paper px-3 font-semibold outline-none focus:border-ink" />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="micro">Angle</span>
          <select value={angle} onChange={(e) => setAngle(e.target.value)} className="h-11 cursor-pointer border border-line bg-paper px-3 outline-none focus:border-ink">
            {ANGLES.filter((a) => a.id !== "follow_up").map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="micro">Steer for every draft</span>
          <textarea
            value={steer}
            onChange={(e) => setSteer(e.target.value)}
            maxLength={1000}
            rows={3}
            placeholder="Keep it under 90 words. Offer the readiness check."
            className="resize-none border border-line bg-paper px-3 py-2.5 outline-none placeholder:text-ink-3 focus:border-ink"
          />
        </label>
        </div>
        <p className="text-small text-ink-3 max-lg:hidden">GTMx writes one draft at a time, when you open the row, so every message is different and nothing is spent ahead. You send each one yourself.</p>
        <div className="max-lg:fixed max-lg:inset-x-0 max-lg:bottom-[calc(var(--spacing-tabbar)+env(safe-area-inset-bottom))] max-lg:z-20 max-lg:border-t max-lg:border-rule max-lg:bg-paper max-lg:px-4 max-lg:py-2">
          <Button variant="primary" className="w-full" disabled={busy || count === 0} onClick={start}>
            {busy ? "Starting…" : `Start with ${count} ${count === 1 ? "person" : "people"}`}
          </Button>
        </div>
        <Link href="/campaigns" className="micro flex min-h-11 items-center hover:text-ink max-lg:hidden">
          ← All campaigns
        </Link>
      </aside>
    </div>
  );
}

function Row({ r, n, state, onToggle }: { r: AudienceRow; n?: number; state: ReturnType<typeof stateOf>; onToggle: (id: string, v: boolean | undefined) => void }) {
  const dim = state === "removed" || state === "out";
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1 border-b border-rule py-3.5 pl-3 sm:grid-cols-[2rem_minmax(0,1fr)_minmax(0,1.1fr)_auto]">
      <span className="pt-0.5 text-[11px] text-ink-3 tabular max-sm:hidden">{n ? String(n).padStart(2, "0") : "—"}</span>
      <span className={`flex min-w-0 flex-col gap-0.5 ${dim ? "text-ink-3 [&_*]:text-ink-3" : ""}`}>
        <span className="truncate font-semibold">
          {r.accountName} <span className="font-normal text-ink-3">· {countryLabel(r.country)}</span>
        </span>
        <span className="truncate text-small text-ink-2">
          {r.contactName ? (
            <>
              {r.contactName}
              {r.contactTitle && <span className="text-ink-3"> · {r.contactTitle}</span>}
            </>
          ) : (
            <span className="text-ink-3">No one on file</span>
          )}
        </span>
        {r.contactReason && <span className="truncate text-[11px] text-ink-3">{r.contactReason}</span>}
      </span>
      <span className={`min-w-0 text-small max-sm:col-span-2 max-sm:row-start-2 ${dim ? "text-ink-3" : "text-ink-2"}`}>
        {r.exclusion ? (
          <>
            <span className="font-semibold text-ink">{EXCLUSION_LABELS[r.exclusion.code]}.</span> {r.exclusion.note}
          </>
        ) : (
          r.whyNow
        )}
      </span>
      <span className="flex justify-end max-sm:col-start-2 max-sm:row-start-1">
        {state === "in" && (
          <button type="button" onClick={() => onToggle(r.accountId, false)} className="h-11 px-3 text-small font-semibold text-ink-3 hover:text-ink" aria-label={`Leave out ${r.accountName}`}>
            Leave out
          </button>
        )}
        {state === "removed" && (
          <button type="button" onClick={() => onToggle(r.accountId, undefined)} className="h-11 px-3 text-small font-semibold text-ink hover:underline" aria-label={`Undo: put ${r.accountName} back`}>
            Undo
          </button>
        )}
        {state === "out" &&
          (r.exclusion?.overridable && r.contactId ? (
            <button type="button" onClick={() => onToggle(r.accountId, true)} className="h-11 border border-ink px-3 text-small font-semibold hover:bg-ink hover:text-paper" aria-label={`Include ${r.accountName}`}>
              Include
            </button>
          ) : (
            <span className="flex h-11 items-center px-3 text-[11px] font-semibold tracking-[0.08em] text-ink-3 uppercase">{r.exclusion?.code === "unsubscribed" ? "Never" : "Can’t reach"}</span>
          ))}
        {state === "added" && (
          <button type="button" onClick={() => onToggle(r.accountId, undefined)} className="h-11 bg-ink px-3 text-small font-semibold text-paper" aria-label={`Included: ${r.accountName}. Press to leave out again`}>
            Included
          </button>
        )}
      </span>
    </li>
  );
}

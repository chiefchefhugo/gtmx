"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link"; // stream: campaigns
import { Button } from "@/components/ui/button";
import {
  CATEGORY_LABELS,
  categoryLabel,
  DRIVER_CATEGORIES,
  DRIVER_SIZE_BANDS,
  scopeSummary,
  type DriverCategory,
  type DriverConfidence,
  type DriverDTO,
} from "@/server/drivers/constants";

export type PresetDTO = { key: string; name: string; description: string; total: number; installed: number };

const input =
  "w-full border border-line bg-paper px-3 text-[1rem] text-ink transition-colors duration-(--duration-quick) placeholder:text-ink-3 hover:border-ink-3 focus:border-ink focus:outline-none sm:text-body";
const one = `${input} h-11`;
const many = `${input} py-2.5 leading-relaxed`;
const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="micro">{label}</span>
      {children}
      {hint && <span className="text-small text-ink-3">{hint}</span>}
    </label>
  );
}

type Form = {
  name: string;
  category: DriverCategory;
  categoryLabel: string;
  description: string;
  countries: string;
  industries: string;
  sizeBands: string[];
  date: string;
  phase: string;
  sourceUrl: string;
  lastChecked: string;
  confidence: DriverConfidence;
  active: boolean;
};

const EMPTY: Form = { name: "", category: "regulation", categoryLabel: "", description: "", countries: "", industries: "", sizeBands: [], date: "", phase: "", sourceUrl: "", lastChecked: "", confidence: "confirmed", active: true };
const csv = (s: string) => s.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);

const toForm = (d: DriverDTO): Form => ({
  name: d.name,
  category: d.category,
  categoryLabel: d.categoryLabel ?? "",
  description: d.description ?? "",
  countries: d.countries.join(", "),
  industries: d.industries.join(", "),
  sizeBands: d.sizeBands,
  date: d.date ?? "",
  phase: d.phase ?? "",
  sourceUrl: d.sourceUrl ?? "",
  lastChecked: d.lastChecked ?? "",
  confidence: d.confidence,
  active: d.active,
});

const fromForm = (f: Form) => ({
  name: f.name.trim(),
  category: f.category,
  categoryLabel: f.categoryLabel.trim() || null,
  description: f.description.trim() || null,
  countries: csv(f.countries).map((c) => c.toUpperCase()),
  industries: csv(f.industries),
  sizeBands: f.sizeBands,
  date: f.date || null,
  phase: f.phase.trim() || null,
  sourceUrl: f.sourceUrl.trim() || null,
  lastChecked: f.lastChecked || null,
  confidence: f.confidence,
  active: f.active,
});

/**
 * Settings → Business drivers. List grouped by category on the left, editor on the right;
 * presets and import share the right column. Keyboard: N new, I import, ⌘S save, Esc close.
 */
export function DriversSettings({ initial, presets: initialPresets }: { initial: DriverDTO[]; presets: PresetDTO[] }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [presets, setPresets] = useState(initialPresets);
  const [sel, setSel] = useState<string | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  const [form, setForm] = useState<Form>(EMPTY);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  const groups = useMemo(() => {
    const by = new Map<DriverCategory, DriverDTO[]>();
    // Upcoming first (nearest date), then ongoing, then the ones already in force.
    const today = new Date().toISOString().slice(0, 10);
    const rank = (d: DriverDTO) => (d.date === null ? 1 : d.date >= today ? 0 : 2);
    const sorted = [...items].sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? (b.date ?? "").localeCompare(a.date ?? "") : (a.date ?? "").localeCompare(b.date ?? "")) || a.name.localeCompare(b.name));
    for (const d of sorted) by.set(d.category, [...(by.get(d.category) ?? []), d]);
    return DRIVER_CATEGORIES.filter((c) => by.has(c)).map((c) => ({ category: c, items: by.get(c)! }));
  }, [items]);

  const reload = useCallback(async () => {
    const r = await fetch("/api/drivers", { cache: "no-store" });
    if (r.ok) {
      const data = (await r.json()) as { items: DriverDTO[]; presets: PresetDTO[] };
      setItems(data.items);
      setPresets(data.presets);
    }
    router.refresh();
  }, [router]);

  const open = useCallback((d: DriverDTO | "new") => {
    setImporting(false);
    setMsg(null);
    setSel(d === "new" ? "new" : d.id);
    setForm(d === "new" ? EMPTY : toForm(d));
    requestAnimationFrame(() => nameRef.current?.focus());
  }, []);

  async function save(e?: React.FormEvent) {
    e?.preventDefault();
    if (!sel || busy) return;
    const body = fromForm(form);
    if (!body.name) return setMsg({ ok: false, text: "A name is needed." });
    setBusy(true);
    const r = await fetch(sel === "new" ? "/api/drivers" : `/api/drivers/${sel}`, { method: sel === "new" ? "POST" : "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: data.error ?? "Could not save." });
    setMsg({ ok: true, text: "Saved." });
    setSel(data.id);
    await reload();
  }

  async function remove() {
    if (!sel || sel === "new" || !confirm("Delete this driver?")) return;
    const r = await fetch(`/api/drivers/${sel}`, { method: "DELETE" });
    if (!r.ok) return setMsg({ ok: false, text: "Could not delete." });
    setSel(null);
    await reload();
  }

  async function preset(key: string, action: "install" | "remove") {
    if (action === "remove" && !confirm("Remove every driver from this preset, including your edits to them?")) return;
    setBusy(true);
    const r = await fetch("/api/drivers/presets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, action }) });
    setBusy(false);
    if (r.ok) {
      setSel(null);
      await reload();
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        if (!sel) return;
        e.preventDefault();
        void save();
        return;
      }
      const t = e.target as HTMLElement;
      const typing = t.matches("input, textarea, select") || t.isContentEditable;
      if (e.key === "Escape") {
        if (typing) t.blur();
        else (setSel(null), setImporting(false));
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "n") (e.preventDefault(), open("new"));
      else if (e.key === "i") (e.preventDefault(), setSel(null), setImporting(true));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const side = sel !== null || importing;
  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
      <section aria-label="Business drivers" className={`flex min-w-0 flex-col lg:col-span-5 ${side ? "max-lg:hidden" : ""}`}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink pb-3">
          <span className="micro tabular">{items.length} drivers</span>
          <span className="flex gap-2">
            <Button variant="secondary" onClick={() => (setSel(null), setImporting(true))}>
              Import <kbd className="micro max-sm:hidden">I</kbd>
            </Button>
            <Button variant="primary" onClick={() => open("new")}>
              New driver <kbd className="micro max-sm:hidden">N</kbd>
            </Button>
          </span>
        </div>
        {groups.map((g) => (
          <div key={g.category} className="flex flex-col">
            <h2 className="micro border-b border-rule pt-5 pb-2">
              {CATEGORY_LABELS[g.category]} <span className="tabular text-ink-3">· {g.items.length}</span>
            </h2>
            <ul className="flex flex-col">
              {g.items.map((d) => {
                const on = sel === d.id;
                return (
                  <li key={d.id} className="border-b border-rule">
                    <button
                      type="button"
                      aria-current={on ? "true" : undefined}
                      onClick={() => open(d)}
                      className={`flex min-h-11 w-full flex-col gap-0.5 py-2.5 pr-2 pl-3 text-left transition-colors duration-(--duration-quick) hover:bg-wash ${on ? "bg-wash" : ""} ${d.active ? "" : "opacity-60"}`}
                    >
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="font-display text-[1.125rem] leading-tight font-semibold tracking-[-0.02em]">{d.name}</span>
                        <span className="shrink-0 text-small font-semibold tabular">{d.date ? fmt.format(new Date(d.date)) : "Ongoing"}</span>
                      </span>
                      {d.phase && <span className="line-clamp-1 text-ink-2">{d.phase}</span>}
                      <span className="text-small text-ink-3">
                        {[d.categoryLabel, scopeSummary(d), d.date && d.date < todayIso ? "in force" : null, d.confidence === "to_confirm" ? "to confirm" : null, d.presetKey ? "preset" : null, d.active ? null : "paused"].filter(Boolean).join(" · ")}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {items.length === 0 && <p className="py-6 text-ink-3">No drivers yet. A driver is a reason to write now, such as a deadline, a funding round or a new leader. Install a preset above, or press N to add your own.</p>}
      </section>

      <div className={`flex min-w-0 flex-col gap-10 lg:col-span-7 ${side ? "" : "max-lg:order-first"}`}>
        {importing && <DriverImport onClose={() => setImporting(false)} onDone={async () => (setImporting(false), await reload())} />}

        {!side && (
          <>
            <section aria-labelledby="presets-h" className="flex flex-col gap-3 border-t border-ink pt-4">
              <h2 id="presets-h" className="micro">
                Presets
              </h2>
              <ul className="flex flex-col">
                {presets.map((p) => (
                  <li key={p.key} className="flex flex-col gap-3 border-b border-rule py-4 sm:flex-row sm:items-start sm:justify-between">
                    <span className="flex max-w-md flex-col gap-1">
                      <span className="font-display text-[1.25rem] leading-tight font-semibold tracking-[-0.02em]">{p.name}</span>
                      <span className="text-ink-2">{p.description}</span>
                      <span className="micro tabular">
                        {p.installed ? `${p.installed} of ${p.total} installed` : `${p.total} drivers`}
                      </span>
                    </span>
                    <span className="flex shrink-0 gap-2">
                      {p.installed < p.total && (
                        <Button variant="secondary" disabled={busy} onClick={() => preset(p.key, "install")}>
                          {p.installed ? "Add missing" : "Install"}
                        </Button>
                      )}
                      {p.installed > 0 && (
                        <Button variant="quiet" disabled={busy} onClick={() => preset(p.key, "remove")}>
                          Remove
                        </Button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            <div className="flex flex-col gap-3 border-t border-ink pt-4 text-ink-2 max-lg:hidden">
              <span className="micro">How this works</span>
              <p className="max-w-md">
                A business driver is a dated or ongoing event that makes an account more likely to buy: a regulation deadline, a funding wave, a leadership change, a trade fair, budget season. Its scope picks the accounts it applies to; empty means any.
              </p>
              <p className="max-w-md">Drivers rank Today&apos;s next moves, fill the Accounts strip, and give every draft and call brief its &ldquo;why now&rdquo;.</p>
              <p className="micro tabular max-sm:hidden">N new · I import · ⌘S save · Esc close</p>
            </div>
          </>
        )}

        {sel !== null && !importing && (
          <form onSubmit={save} className="flex flex-col gap-6 border-t border-ink pt-4" aria-label="Driver editor">
            <div className="flex items-center justify-between">
              <span className="micro">{sel === "new" ? "New driver" : "Edit driver"}</span>
              {/* stream: campaigns */}
              {sel !== "new" && (
                <Link href={`/campaigns/new?driver=${sel}`} className="ml-auto flex min-h-11 items-center px-2 text-small font-semibold hover:underline">
                  Start a campaign →
                </Link>
              )}
              <button type="button" onClick={() => setSel(null)} className="micro flex min-h-11 items-center px-2 hover:text-ink">
                Close · Esc
              </button>
            </div>
            <Field label="Name" hint='Short, reads well before "in 14 days": "Poland KSeF", "Nordic logistics fair".'>
              <input ref={nameRef} className={one} value={form.name} maxLength={200} onChange={set("name")} required />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Category">
                <select className={`${one} cursor-pointer`} value={form.category} onChange={set("category")}>
                  {DRIVER_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Own label" hint="Optional, e.g. Trade fair.">
                <input className={one} value={form.categoryLabel} maxLength={60} onChange={set("categoryLabel")} placeholder={CATEGORY_LABELS[form.category]} />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Date" hint="Leave empty for an ongoing driver.">
                <input type="date" className={one} value={form.date} onChange={set("date")} />
              </Field>
              <Field label="Phase or notes">
                <input className={one} value={form.phase} maxLength={500} onChange={set("phase")} />
              </Field>
            </div>
            <Field label="Description">
              <textarea className={many} rows={2} value={form.description} maxLength={2000} onChange={set("description")} />
            </Field>
            <fieldset className="flex flex-col gap-4 border-t border-rule pt-4">
              <legend className="micro pb-2">Applies to · empty means any</legend>
              <Field label="Countries" hint="Two-letter codes: FI, DE, PL. Matches HQ and every entity.">
                <input className={one} value={form.countries} onChange={set("countries")} />
              </Field>
              <Field label="Industries" hint="Comma separated. Matches when the account's industry contains the word.">
                <input className={one} value={form.industries} onChange={set("industries")} />
              </Field>
              <div className="flex flex-col gap-1.5">
                <span className="micro">Company size (employees)</span>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Company size">
                  {DRIVER_SIZE_BANDS.map((b) => {
                    const on = form.sizeBands.includes(b);
                    return (
                      <button
                        key={b}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setForm((f) => ({ ...f, sizeBands: on ? f.sizeBands.filter((x) => x !== b) : [...f.sizeBands, b] }))}
                        className={`h-11 min-w-20 border px-3 font-semibold tabular transition-colors duration-(--duration-quick) ${on ? "border-ink bg-ink text-paper" : "border-line text-ink-2 hover:text-ink"}`}
                      >
                        {b}
                      </button>
                    );
                  })}
                </div>
              </div>
            </fieldset>
            <fieldset className="flex flex-col gap-4 border-t border-rule pt-4">
              <legend className="micro pb-2">Source</legend>
              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
                <Field label="Source URL">
                  <input type="url" className={one} value={form.sourceUrl} maxLength={500} onChange={set("sourceUrl")} placeholder="https://" />
                </Field>
                <Field label="Last checked">
                  <input type="date" className={one} value={form.lastChecked} onChange={set("lastChecked")} />
                </Field>
              </div>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Confidence">
                {(["confirmed", "to_confirm"] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={form.confidence === c}
                    onClick={() => setForm((f) => ({ ...f, confidence: c }))}
                    className={`h-11 border px-4 font-semibold transition-colors duration-(--duration-quick) ${form.confidence === c ? "border-ink bg-ink text-paper" : "border-line text-ink-2 hover:text-ink"}`}
                  >
                    {c === "confirmed" ? "Confirmed" : "To confirm"}
                  </button>
                ))}
              </div>
              <label className="flex min-h-11 items-center gap-3">
                <input type="checkbox" className="size-5 accent-ink" checked={form.active} onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))} />
                <span>Active: counts in scores, strips and drafts</span>
              </label>
            </fieldset>
            <div className="flex flex-wrap items-center gap-3 border-t border-ink pt-4">
              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? "Saving…" : "Save"} <kbd className="micro max-sm:hidden">⌘S</kbd>
              </Button>
              {sel !== "new" && (
                <Button type="button" variant="quiet" onClick={remove}>
                  Delete
                </Button>
              )}
              <span role="status" aria-live="polite" className={`text-small font-medium ${msg && !msg.ok ? "text-signal" : "text-ink-2"}`}>
                {msg?.text}
              </span>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

type Preview = { drivers: { name: string; category: DriverCategory; categoryLabel?: string | null; date: string | null; countries: string[]; industries: string[]; sizeBands: string[] }[]; errors: { row: number; message: string }[]; saved: { created: number; updated: number } | null };

const TEMPLATE =
  "name,category,date,countries,industries,sizes,phase,description,source,confidence\n" +
  '"Nordic logistics fair","Trade fair","2027-03-10","FI;SE","Logistics","","Stand B12","Buyers plan next year\'s tools here.","https://example.com","confirmed"\n';

/** Paste a table from a spreadsheet or choose a CSV; preview; save. */
function DriverImport({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [prev, setPrev] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  async function run(commit: boolean) {
    setBusy(true);
    setErr(null);
    const r = await fetch("/api/drivers/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, commit }) });
    const data = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setErr(data.error ?? "Could not read that.");
    setPrev(data);
    if (commit && data.saved) onDone();
  }

  return (
    <section aria-label="Import drivers" className="flex flex-col gap-5 border-t border-ink pt-4">
      <div className="flex items-center justify-between">
        <span className="micro">Import drivers</span>
        <button type="button" onClick={onClose} className="micro flex min-h-11 items-center px-2 hover:text-ink">
          Close · Esc
        </button>
      </div>
      <p className="max-w-lg text-ink-2">
        Paste rows from a spreadsheet or a CSV with a header row. Columns: <code>name</code> (needed), <code>category</code>, <code>date</code> (YYYY-MM-DD, empty = ongoing), <code>countries</code>, <code>industries</code>, <code>sizes</code>, <code>phase</code>, <code>description</code>, <code>source</code>, <code>confidence</code>. Same name and date updates a driver.
      </p>
      <textarea
        aria-label="Pasted rows or CSV"
        autoFocus
        value={text}
        onChange={(e) => (setText(e.target.value), setPrev(null))}
        rows={10}
        className="w-full border border-line bg-paper px-3 py-2.5 font-mono text-[0.875rem] leading-relaxed hover:border-ink-3 focus:border-ink focus:outline-none"
      />
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={file}
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/plain"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) (setText(await f.text()), setPrev(null));
          }}
        />
        <Button variant="secondary" onClick={() => file.current?.click()}>
          Choose a CSV
        </Button>
        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`} download="gtmx-drivers-template.csv" className="micro flex min-h-11 items-center hover:text-ink">
          Download template
        </a>
        <Button variant="primary" disabled={busy || !text.trim()} onClick={() => run(false)}>
          Preview
        </Button>
      </div>
      {err && <p role="alert" className="font-medium text-signal">{err}</p>}
      {prev && (
        <div className="flex flex-col gap-3" aria-live="polite">
          <span className="micro tabular">
            {prev.drivers.length} ready · {prev.errors.length} skipped
          </span>
          <ul>
            {prev.drivers.map((d, i) => (
              <li key={i} className="flex flex-col border-b border-rule py-2.5">
                <span className="font-semibold">{d.name}</span>
                <span className="text-small text-ink-3">
                  {[categoryLabel(d), d.date ? fmt.format(new Date(d.date)) : "Ongoing", scopeSummary(d)].join(" · ")}
                </span>
              </li>
            ))}
            {prev.errors.map((e, i) => (
              <li key={`e${i}`} className="border-b border-rule py-2.5 text-small text-signal">
                Row {e.row}: {e.message}
              </li>
            ))}
          </ul>
          {prev.drivers.length > 0 && (
            <div>
              <Button variant="primary" disabled={busy} onClick={() => run(true)}>
                Save {prev.drivers.length} {prev.drivers.length === 1 ? "driver" : "drivers"}
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

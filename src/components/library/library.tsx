"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { badObjectionLines, completeness, driverChips, EMPTY, fromForm, SIZE_BANDS, toForm, type DriverOption, type FormState, type ProductDTO } from "./form";
import { ImportPanel } from "./import-panel";

const input =
  "w-full border border-line bg-paper px-3 text-[1rem] text-ink transition-colors duration-(--duration-quick) placeholder:text-ink-3 hover:border-ink-3 focus:border-ink focus:outline-none sm:text-body";
const one = `${input} h-11`;
const many = `${input} py-2.5 leading-relaxed`;

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="micro">{label}</span>
      {children}
      {hint && <span className="text-small text-ink-3">{hint}</span>}
    </label>
  );
}

/** Product library: list on the left, editor on the right. Keyboard first: n new, j/k move, e edit, i import, Cmd+S save, Esc close. */
export function Library({ initial, drivers = [] }: { initial: ProductDTO[]; drivers?: DriverOption[] }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [sel, setSel] = useState<string | "new" | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [cursor, setCursor] = useState(0);
  const nameRef = useRef<HTMLInputElement>(null);
  const isExample = items.length > 0 && items.every((p) => p.isExample);

  const open = useCallback((p: ProductDTO | "new") => {
    setImporting(false);
    setMsg(null);
    if (p === "new") {
      setSel("new");
      setForm(EMPTY);
    } else {
      setSel(p.id);
      setForm(toForm(p));
    }
    requestAnimationFrame(() => nameRef.current?.focus());
  }, []);

  const reload = useCallback(async () => {
    const r = await fetch("/api/products", { cache: "no-store" });
    if (r.ok) setItems(((await r.json()) as { items: ProductDTO[] }).items);
    router.refresh();
  }, [router]);

  async function save(e?: React.FormEvent) {
    e?.preventDefault();
    if (!sel || busy) return;
    const body = fromForm(form);
    if (!body.name || !body.oneLiner) return setMsg({ ok: false, text: "A name and a one-liner are needed." });
    setBusy(true);
    const r = await fetch(sel === "new" ? "/api/products" : `/api/products/${sel}`, { method: sel === "new" ? "POST" : "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setMsg({ ok: false, text: data.error ?? "Could not save." });
    setMsg({ ok: true, text: "Saved." });
    setSel(data.id);
    await reload();
  }

  async function remove() {
    if (!sel || sel === "new" || !confirm("Delete this product?")) return;
    const r = await fetch(`/api/products/${sel}`, { method: "DELETE" });
    if (!r.ok) return setMsg({ ok: false, text: "Could not delete." });
    setSel(null);
    await reload();
  }

  // Keyboard: only when not typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void save();
        return;
      }
      const t = e.target as HTMLElement;
      const typing = t.matches("input, textarea, select") || t.isContentEditable;
      if (e.key === "Escape") {
        if (typing) t.blur();
        else {
          setSel(null);
          setImporting(false);
        }
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "n") (e.preventDefault(), open("new"));
      else if (e.key === "i") (e.preventDefault(), setSel(null), setImporting(true));
      else if (e.key === "j" || e.key === "ArrowDown") (e.preventDefault(), setCursor((c) => Math.min(c + 1, items.length - 1)));
      else if (e.key === "k" || e.key === "ArrowUp") (e.preventDefault(), setCursor((c) => Math.max(c - 1, 0)));
      else if ((e.key === "e" || e.key === "Enter") && items[cursor] && !t.closest("button, a")) (e.preventDefault(), open(items[cursor]));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const bad = useMemo(() => badObjectionLines(form.objections), [form.objections]);
  const chips = useMemo(() => driverChips(drivers), [drivers]);
  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const showEditor = sel !== null;

  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
      <section aria-label="Products" className={`flex min-w-0 flex-col lg:col-span-5 ${showEditor || importing ? "max-lg:hidden" : ""}`}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink pb-3">
          <span className="micro tabular">{items.filter((p) => !p.isExample).length} products</span>
          <span className="flex gap-2">
            <Button variant="secondary" onClick={() => (setSel(null), setImporting(true))}>
              Import <kbd className="micro max-sm:hidden">I</kbd>
            </Button>
            <Button variant="primary" onClick={() => open("new")}>
              New product <kbd className="micro max-sm:hidden">N</kbd>
            </Button>
          </span>
        </div>
        {isExample && (
          <p className="border-b border-rule py-3 text-small text-ink-2">
            These three are examples so you can see the shape. They never reach a draft, and disappear when you save your first product.
          </p>
        )}
        <ul role="listbox" aria-label="Products" className="flex flex-col">
          {items.map((p, i) => {
            const c = completeness(p);
            const active = sel === p.id;
            return (
              <li key={p.id} role="option" aria-selected={active} className="border-b border-rule">
                <button
                  type="button"
                  onClick={() => (setCursor(i), open(p))}
                  className={`flex min-h-11 w-full flex-col gap-1 py-3 pr-2 text-left transition-colors duration-(--duration-quick) hover:bg-wash ${cursor === i ? "border-l-2 border-ink pl-3" : "pl-3.5"} ${active ? "bg-wash" : ""}`}
                >
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="font-display text-[1.25rem] leading-tight font-semibold tracking-[-0.02em]">{p.name}</span>
                    {!p.isExample && <span className="micro tabular shrink-0" title={c.missing.length ? `Missing: ${c.missing.join(", ")}` : "Complete"}>{c.done}/{c.total}</span>}
                  </span>
                  <span className="line-clamp-2 text-ink-2">{p.oneLiner}</span>
                  {p.isExample ? (
                    <span className="micro">Example — replace with yours</span>
                  ) : (
                    <span className="text-small text-ink-3">{[p.industries.slice(0, 3).join(", "), p.countries.join(" ")].filter(Boolean).join(" · ") || "Not yet described"}</span>
                  )}
                </button>
              </li>
            );
          })}
          {items.length === 0 && <li className="py-6 text-ink-3">No products yet. Press N to add one, or I to import.</li>}
        </ul>
      </section>

      <div className="min-w-0 lg:col-span-7">
        {importing && (
          <ImportPanel
            onClose={() => setImporting(false)}
            onDone={async () => {
              setImporting(false);
              await reload();
            }}
          />
        )}
        {!importing && !showEditor && (
          <div className="hidden flex-col gap-3 border-t border-ink pt-4 text-ink-2 lg:flex">
            <span className="micro">How this works</span>
            <p className="max-w-md">
              Every draft is matched to one or two of these products by industry, company size, the business drivers it answers, and the pains in your notes. The better described, the sharper the draft.
            </p>
            <p className="micro tabular">N new · J/K move · E edit · I import · ⌘S save · Esc close</p>
          </div>
        )}
        {showEditor && !importing && (
          <form onSubmit={save} className="flex flex-col gap-6 border-t border-ink pt-4" aria-label="Product editor">
            <div className="flex items-center justify-between">
              <span className="micro">{sel === "new" ? "New product" : "Edit product"}</span>
              <button type="button" onClick={() => setSel(null)} className="micro flex min-h-11 items-center px-2 hover:text-ink">
                Close · Esc
              </button>
            </div>
            <Field label="Name">
              <input ref={nameRef} className={one} value={form.name} maxLength={200} onChange={set("name")} required />
            </Field>
            <Field label="One-liner" hint="What it does, in one sentence a CFO would repeat.">
              <input className={one} value={form.oneLiner} maxLength={500} onChange={set("oneLiner")} required />
            </Field>
            <fieldset className="flex flex-col gap-4 border-t border-rule pt-4">
              <legend className="micro pb-2">Who it is for</legend>
              <Field label="Industries" hint="Comma separated: Logistics, Retail">
                <input className={one} value={form.industries} onChange={set("industries")} />
              </Field>
              <div className="flex flex-col gap-1.5">
                <span className="micro">Company size (employees)</span>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Company size">
                  {SIZE_BANDS.map((b) => {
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
              <Field label="Countries it works in" hint="Two-letter codes: FI, DE, FR. A business driver in these countries raises the fit.">
                <input className={one} value={form.countries} onChange={set("countries")} />
              </Field>
              <div className="flex flex-col gap-1.5">
                <span className="micro">Drivers it answers</span>
                {chips.length === 0 ? (
                  <span className="text-small text-ink-3">
                    No business drivers yet. <a href="/settings/drivers" className="font-semibold text-ink underline decoration-rule underline-offset-4">Add them in Settings</a>.
                  </span>
                ) : (
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Drivers it answers">
                    {chips.map((c) => {
                      const on = c.ids.some((id) => form.driverIds.includes(id));
                      return (
                        <button
                          key={c.name}
                          type="button"
                          aria-pressed={on}
                          title={c.label}
                          onClick={() =>
                            setForm((f) => ({ ...f, driverIds: on ? f.driverIds.filter((x) => !c.ids.includes(x)) : [...new Set([...f.driverIds, ...c.ids])] }))
                          }
                          className={`min-h-11 border px-3 text-left text-small font-semibold transition-colors duration-(--duration-quick) ${on ? "border-ink bg-ink text-paper" : "border-line text-ink-2 hover:text-ink"}`}
                        >
                          {c.name}
                        </button>
                      );
                    })}
                  </div>
                )}
                <span className="text-small text-ink-3">An account where a picked driver applies ranks this product first.</span>
              </div>
              <Field label="Who it fits, in words" hint="Optional. Titles, situations.">
                <input className={one} value={form.whoItFits} onChange={set("whoItFits")} />
              </Field>
            </fieldset>
            <Field label="Pains it removes" hint="One per line. Matched against what you know about the account.">
              <textarea className={many} rows={3} value={form.pains} onChange={set("pains")} />
            </Field>
            <Field label="Proof points" hint='One per line, with a number: "Finnish logistics group cut AP keying 70%".'>
              <textarea className={many} rows={3} value={form.proofPoints} onChange={set("proofPoints")} />
            </Field>
            <Field label="Objections and answers" hint="One per line: Objection => Answer. Used when a reply pushes back.">
              <textarea className={many} rows={4} value={form.objections} onChange={set("objections")} />
              {bad.length > 0 && <span role="alert" className="text-small font-medium text-signal">{bad.length} line{bad.length > 1 ? "s" : ""} without =&gt; will be dropped.</span>}
            </Field>
            <Field label="Links" hint="One per line.">
              <textarea className={many} rows={2} value={form.links} onChange={set("links")} />
            </Field>
            <Field label="Pricing notes" hint="For you only. Never put in a draft.">
              <input className={one} value={form.pricingNotes} onChange={set("pricingNotes")} />
            </Field>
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

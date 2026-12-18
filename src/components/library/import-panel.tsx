"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";

type Preview = {
  products: { name: string; oneLiner: string; proofPoints: string[]; objections: unknown[] }[];
  errors: { row: number; message: string }[];
  saved: { created: number; updated: number } | null;
};

const TEMPLATE =
  "name,one_liner,industries,sizes,countries,pains,proof_points,objections,links\n" +
  '"My product","One sentence on what it does.","Logistics;Retail","250-999;1000-4999","DE;FR","Manual AP keying","Finnish logistics group cut AP keying 70%","Too expensive => Pays back in 9 months","https://example.com"\n';

/** Paste text or drop a CSV; preview what will be created; then save. */
export function ImportPanel({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [prev, setPrev] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  async function run(commit: boolean) {
    setBusy(true);
    setErr(null);
    const r = await fetch("/api/products/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, commit }) });
    const data = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setErr(data.error ?? "Could not read that.");
    setPrev(data);
    if (commit && data.saved) onDone();
  }

  return (
    <section aria-label="Import products" className="flex flex-col gap-5 border-t border-ink pt-4">
      <div className="flex items-center justify-between">
        <span className="micro">Import products</span>
        <button type="button" onClick={onClose} className="micro flex min-h-11 items-center px-2 hover:text-ink">
          Close · Esc
        </button>
      </div>
      <p className="max-w-lg text-ink-2">
        Paste a description, or a CSV with a header row. Text: <code>Name:</code>, <code>One-liner:</code>, <code>Industries:</code>, <code>Pains:</code>, <code>Proof points:</code>, <code>Objections: Too dear =&gt; Pays back in 9 months</code>. Separate products with a line of <code>---</code>.
      </p>
      <textarea
        aria-label="Pasted text or CSV"
        autoFocus
        value={text}
        onChange={(e) => (setText(e.target.value), setPrev(null))}
        rows={12}
        className="w-full border border-line bg-paper px-3 py-2.5 font-mono text-[0.875rem] leading-relaxed hover:border-ink-3 focus:border-ink focus:outline-none"
      />
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={file}
          type="file"
          accept=".csv,.txt,text/csv,text/plain"
          className="sr-only"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) (setText(await f.text()), setPrev(null));
          }}
        />
        <Button variant="secondary" onClick={() => file.current?.click()}>
          Choose a CSV
        </Button>
        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`} download="gtmx-products-template.csv" className="micro flex min-h-11 items-center hover:text-ink">
          Download template
        </a>
        <Button variant="primary" disabled={busy || !text.trim()} onClick={() => run(false)}>
          Preview
        </Button>
      </div>
      {err && <p role="alert" className="font-medium text-signal">{err}</p>}
      {prev && (
        <div className="flex flex-col gap-3" aria-live="polite">
          <span className="micro tabular">{prev.products.length} ready · {prev.errors.length} skipped</span>
          <ul>
            {prev.products.map((p, i) => (
              <li key={i} className="flex flex-col border-b border-rule py-2.5">
                <span className="font-semibold">{p.name}</span>
                <span className="text-ink-2">{p.oneLiner}</span>
                <span className="text-small text-ink-3">{p.proofPoints.length} proof points · {p.objections.length} objections</span>
              </li>
            ))}
            {prev.errors.map((e, i) => (
              <li key={`e${i}`} className="border-b border-rule py-2.5 text-small text-signal">
                Item {e.row}: {e.message}
              </li>
            ))}
          </ul>
          {prev.products.length > 0 && (
            <div>
              <Button variant="primary" disabled={busy} onClick={() => run(true)}>
                Save {prev.products.length} {prev.products.length === 1 ? "product" : "products"}
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

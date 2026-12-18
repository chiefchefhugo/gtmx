"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ImportJob, ImportPreview, ImportResult } from "@/lib/types";
import { Button } from "../ui/button";
import { Section } from "../ui/section";
import { EXTRA, IGNORE, errorsToCsv, mapPreviewRows, mappingProblem } from "./map-preview";

type Kind = "accounts" | "contacts";
type Step = 1 | 2 | 3;
const STEPS = ["Upload", "Map", "Review"] as const;
const ACCEPT = ".xlsx,.xls,.csv,.tsv,.txt";
const when = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const n = (x: number) => x.toLocaleString("en-GB");

async function fetchPreview(file: File, kind?: Kind): Promise<ImportPreview> {
  const fd = new FormData();
  fd.set("file", file);
  if (kind) fd.set("kind", kind);
  const res = await fetch("/api/import/preview", { method: "POST", body: fd });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? "Could not read that file.");
  return body;
}

/** POST the file with upload progress (fetch has none), then wait for the server to finish. */
function commit(file: File, kind: Kind, mapping: Record<string, string>, onUpload: (pct: number) => void): Promise<ImportResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/import/commit");
    xhr.upload.onprogress = (e) => e.lengthComputable && onUpload(e.loaded / e.total);
    xhr.onload = () => {
      let body: (ImportResult & { error?: string }) | null = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* handled below */
      }
      if (xhr.status >= 200 && xhr.status < 300 && body) resolve(body);
      else reject(new Error(body?.error ?? "Import failed."));
    };
    xhr.onerror = () => reject(new Error("Network error. Nothing was lost; try again."));
    const fd = new FormData();
    fd.set("file", file);
    fd.set("kind", kind);
    fd.set("mapping", JSON.stringify(mapping));
    xhr.send(fd);
  });
}

export function ImportWizard() {
  const [step, setStep] = useState<Step>(1);
  const [kind, setKind] = useState<Kind | "auto">("auto");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [drag, setDrag] = useState(false);
  const [upload, setUpload] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [history, setHistory] = useState<ImportJob[] | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const loadHistory = useCallback(async () => {
    try {
      const r = await fetch("/api/import/commit", { cache: "no-store" });
      const b = await r.json();
      setHistory(Array.isArray(b) ? b : (b.items ?? []));
    } catch {
      setHistory([]);
    }
  }, []);
  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const read = async (f: File, k: Kind | "auto" = kind) => {
    setError(null);
    setReading(true);
    try {
      const p = await fetchPreview(f, k === "auto" ? undefined : k);
      setFile(f);
      setPreview(p);
      setMapping(p.suggestedMapping);
      setStep(2);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setReading(false);
    }
  };

  const switchKind = (k: Kind) => {
    setKind(k);
    if (file && preview && step === 2) void read(file, k);
  };

  const reset = () => {
    setStep(1);
    setFile(null);
    setPreview(null);
    setResult(null);
    setError(null);
    setUpload(null);
    if (input.current) input.current.value = "";
  };

  const run = async () => {
    if (!file || !preview) return;
    setRunning(true);
    setError(null);
    setUpload(0);
    try {
      setResult(await commit(file, preview.kind, mapping, setUpload));
      void loadHistory();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  };

  const problem = preview ? mappingProblem(preview.kind, mapping) : null;
  const mapped = preview ? preview.headers.filter((h) => mapping[h] && mapping[h] !== EXTRA) : [];
  const extras = preview ? preview.headers.filter((h) => mapping[h] === EXTRA) : [];
  const ignored = preview ? preview.headers.filter((h) => mapping[h] === IGNORE) : [];
  const mp = preview ? mapPreviewRows(preview.sample, mapping, preview.targetFields) : null;
  const dupes = Object.values(mapping).filter((v) => v && v !== EXTRA).filter((v, i, a) => a.indexOf(v) !== i);

  const download = () => {
    if (!result) return;
    const url = URL.createObjectURL(new Blob([errorsToCsv(result.errors)], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `import-errors-${result.jobId.slice(0, 8)}.csv` });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-10">
      <ol className="flex border-b border-ink" aria-label="Import steps">
        {STEPS.map((label, i) => {
          const num = (i + 1) as Step;
          const done = num < step && !result;
          const cur = num === step;
          return (
            <li key={label} className="flex-1" aria-current={cur ? "step" : undefined}>
              <button
                type="button"
                disabled={!done}
                onClick={() => setStep(num)}
                className={`flex min-h-11 w-full items-baseline gap-2 pb-3 text-left ${cur ? "text-ink" : done ? "text-ink-2 hover:text-ink" : "text-ink-3"}`}
              >
                <span className="tabular text-[0.6875rem] font-semibold tracking-[0.12em]">{String(num).padStart(2, "0")}</span>
                <span className={`font-display text-[1.25rem] tracking-[-0.02em] sm:text-[1.75rem] ${cur ? "font-semibold" : "font-medium"}`}>{label}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {error && (
        <p role="alert" className="border-l-2 border-signal pl-3 text-body">
          {error}
        </p>
      )}

      {step === 1 && (
        <section aria-label="Upload" className="flex flex-col gap-6">
          <fieldset className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <legend className="micro pb-2">What is in the file</legend>
            {(["auto", "accounts", "contacts"] as const).map((k) => (
              <label key={k} className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
                <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} className="size-4 accent-ink" />
                {k === "auto" ? "Detect for me" : k === "accounts" ? "Accounts" : "Contacts"}
              </label>
            ))}
          </fieldset>
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              const f = e.dataTransfer.files[0];
              if (f) void read(f);
            }}
            className={`flex min-h-64 cursor-pointer flex-col items-center justify-center gap-3 border border-dashed px-6 py-12 text-center transition-colors duration-(--duration-quick) ${
              drag ? "border-ink bg-wash" : "border-line hover:border-ink"
            }`}
          >
            <span className="font-display text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">
              {reading ? "Reading the file…" : "Drop a spreadsheet here"}
            </span>
            <span className="text-ink-3">or choose Excel or CSV, up to 20 MB and 20,000 rows</span>
            <span className="mt-2 inline-flex h-11 items-center border border-ink px-4 font-semibold">Choose file</span>
            <input
              ref={input}
              type="file"
              accept={ACCEPT}
              className="sr-only"
              onChange={(e) => e.target.files?.[0] && void read(e.target.files[0])}
            />
          </label>
        </section>
      )}

      {step === 2 && preview && mp && (
        <section aria-label="Map columns" className="flex flex-col gap-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <p className="text-ink-2">
              <span className="font-semibold text-ink">{preview.filename}</span> · <span className="tabular">{n(preview.totalRows)}</span> rows ·{" "}
              <span className="tabular">{preview.headers.length}</span> columns
            </p>
            <div className="flex" role="group" aria-label="Import as">
              {(["accounts", "contacts"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={preview.kind === k}
                  onClick={() => preview.kind !== k && switchKind(k)}
                  className={`h-11 px-4 font-semibold ${preview.kind === k ? "bg-ink text-paper" : "text-ink-3 hover:text-ink"}`}
                >
                  {k === "accounts" ? "Accounts" : "Contacts"}
                </button>
              ))}
            </div>
          </div>

          <Section id="columns" title="Where each column goes" size="title">
            <ul>
              {preview.headers.map((h) => (
                <li key={h} className="grid grid-cols-1 gap-x-6 gap-y-1 border-b border-rule py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_16rem] md:items-center">
                  <span className="truncate font-semibold">{h}</span>
                  <span className="truncate text-small text-ink-3">{preview.sample.find((r) => r[h])?.[h] ?? "empty in the first rows"}</span>
                  <select
                    aria-label={`Target for ${h}`}
                    value={mapping[h] ?? EXTRA}
                    onChange={(e) => setMapping((m) => ({ ...m, [h]: e.target.value }))}
                    className="h-11 w-full border border-line bg-paper px-2 focus:border-ink focus:outline-none"
                  >
                    <optgroup label="Field">
                      {preview.targetFields.map((f) => (
                        <option key={f.key} value={f.key}>
                          {f.label}
                          {f.required ? " (required)" : ""}
                        </option>
                      ))}
                    </optgroup>
                    <option value={EXTRA}>Keep as extra</option>
                    <option value={IGNORE}>Ignore</option>
                  </select>
                </li>
              ))}
            </ul>
            {(problem || dupes.length > 0) && (
              <p role="status" className="pt-3 text-small text-ink-2">
                {problem ?? `Two columns map to ${dupes[0]}; the first filled one wins.`}
              </p>
            )}
          </Section>

          <Section id="preview" title="First five rows, as GTMx will read them" aside={`${extras.length} kept as extra · ${ignored.length} ignored`}>
            {mp.columns.length === 0 ? (
              <p className="py-4 text-small text-ink-3">Nothing mapped yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-max text-left">
                  <thead>
                    <tr className="micro border-b border-rule">
                      {mp.columns.map((c) => (
                        <th key={c.key} className="py-2 pr-6 font-semibold">
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {mp.rows.map((r, i) => (
                      <tr key={i} className="border-b border-rule">
                        {mp.columns.map((c) => (
                          <td key={c.key} className="max-w-64 truncate py-2.5 pr-6 tabular">
                            {r[c.key] ?? <span className="text-ink-3">–</span>}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          <div className="flex flex-wrap justify-between gap-3">
            <Button variant="quiet" onClick={reset}>
              Start over
            </Button>
            <Button variant="primary" disabled={!!problem} onClick={() => setStep(3)}>
              Review
            </Button>
          </div>
        </section>
      )}

      {step === 3 && preview && !result && (
        <section aria-label="Review" className="flex flex-col gap-8">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-6 border-b border-rule pb-6 sm:grid-cols-4">
            {[
              ["Rows", n(preview.totalRows)],
              ["Importing as", preview.kind === "accounts" ? "Accounts" : "Contacts"],
              ["Mapped columns", String(mapped.length)],
              ["Extra / ignored", `${extras.length} / ${ignored.length}`],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="micro">{k}</dt>
                <dd className="font-display text-[2rem] leading-tight font-semibold tracking-[-0.03em] tabular">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="max-w-2xl text-ink-2">
            Existing records are matched by domain, business ID, then name. Re-importing fills blanks and never overwrites what you edited.
            {preview.kind === "contacts" && " Companies not yet in GTMx are created."}
          </p>
          {running && (
            <div className="flex flex-col gap-2" role="status" aria-live="polite">
              <div className="h-1 bg-rule">
                <div
                  className={`h-full bg-ink origin-left transition-transform duration-(--duration-base) ${upload !== null && upload >= 1 ? "animate-pulse" : ""}`}
                  style={{ transform: `scaleX(${upload === null ? 0 : upload >= 1 ? 1 : Math.max(0.03, upload)})` }}
                />
              </div>
              <p className="text-small text-ink-3">
                {upload !== null && upload < 1 ? `Uploading ${Math.round(upload * 100)}%` : `Matching and saving ${n(preview.totalRows)} rows…`}
              </p>
            </div>
          )}
          <div className="flex flex-wrap justify-between gap-3">
            <Button variant="quiet" disabled={running} onClick={() => setStep(2)}>
              Back to mapping
            </Button>
            <Button variant="primary" disabled={running} onClick={run}>
              {running ? "Importing…" : `Import ${n(preview.totalRows)} rows`}
            </Button>
          </div>
        </section>
      )}

      {result && preview && (
        <section aria-label="Result" className="flex flex-col gap-8">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-6 border-b border-rule pb-6 sm:grid-cols-4 lg:grid-cols-5">
            {[
              ["Inserted", result.inserted],
              ["Updated", result.updated],
              ["Skipped", result.skipped],
              ...(result.accountsCreated !== undefined ? [["Accounts created", result.accountsCreated]] : []),
              ["Row errors", result.errors.length],
            ].map(([k, v]) => (
              <div key={k as string}>
                <dt className="micro">{k}</dt>
                <dd className="font-display text-[3rem] leading-none font-semibold tracking-[-0.04em] tabular">{n(v as number)}</dd>
              </div>
            ))}
          </dl>
          {result.errors.length > 0 && (
            <div className="flex flex-col gap-3">
              <ul className="max-h-56 overflow-auto border-y border-rule">
                {result.errors.slice(0, 50).map((e, i) => (
                  <li key={i} className="grid grid-cols-[4rem_1fr] gap-3 border-b border-rule py-2 text-small last:border-b-0">
                    <span className="tabular text-ink-3">Row {e.row}</span>
                    <span>{e.message}</span>
                  </li>
                ))}
              </ul>
              <div className="flex items-center gap-4">
                <Button onClick={download}>Download errors as CSV</Button>
                {result.errors.length > 50 && <span className="text-small text-ink-3">Showing 50 of {n(result.errors.length)}</span>}
              </div>
            </div>
          )}
          <div className="flex flex-wrap justify-between gap-3">
            <Button variant="quiet" onClick={reset}>
              Import another file
            </Button>
            <Link href="/accounts" className="inline-flex h-11 items-center justify-center bg-ink px-4 font-semibold text-paper hover:bg-ink-2">
              Go to accounts
            </Link>
          </div>
        </section>
      )}

      <Section id="history" title="Import history" size="micro">
        {history === null ? (
          <p className="py-4 text-small text-ink-3">Loading…</p>
        ) : history.length === 0 ? (
          <p className="py-4 text-small text-ink-3">No imports yet.</p>
        ) : (
          <ul>
            {history.map((j) => (
              <li key={j.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 border-b border-rule py-3 md:grid-cols-[9rem_minmax(0,1fr)_6rem_auto]">
                <span className="tabular text-small text-ink-3 max-md:col-span-2">{when.format(new Date(j.createdAt))}</span>
                <span className="truncate font-semibold">{j.filename}</span>
                <span className="text-small text-ink-3 max-md:hidden">{j.kind}</span>
                <span className="text-right text-small tabular text-ink-2">
                  {j.status === "failed" ? "Failed" : `${n(j.inserted)} new · ${n(j.updated)} updated · ${n(j.skipped)} skipped`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

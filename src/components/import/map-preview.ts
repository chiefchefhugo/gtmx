/** Pure helpers for the import wizard: live mapped preview and the error CSV. */

export const IGNORE = "";
export const EXTRA = "extra";

export type TargetField = { key: string; label: string; required?: boolean };
export type PreviewCell = { field: string; label: string; value: string };

/**
 * Applies the chosen mapping to sample rows the way the server does:
 * first non-empty column wins per field; "extra" columns are listed together; ignored ones vanish.
 */
export function mapPreviewRows(
  sample: Record<string, string>[],
  mapping: Record<string, string>,
  fields: TargetField[],
): { columns: { key: string; label: string }[]; rows: Record<string, string>[]; extraCount: number } {
  const used = new Set(Object.values(mapping).filter((v) => v !== IGNORE && v !== EXTRA));
  const columns = fields.filter((f) => used.has(f.key)).map((f) => ({ key: f.key, label: f.label }));
  const extraHeaders = Object.entries(mapping).filter(([, v]) => v === EXTRA).map(([h]) => h);
  const rows = sample.slice(0, 5).map((row) => {
    const out: Record<string, string> = {};
    for (const [header, key] of Object.entries(mapping)) {
      if (key === IGNORE || key === EXTRA) continue;
      const v = (row[header] ?? "").trim();
      if (v && !out[key]) out[key] = v;
    }
    return out;
  });
  return { columns, rows, extraCount: extraHeaders.length };
}

/** Missing required fields given the mapping (kind decides the rule, as the server does). */
export function mappingProblem(kind: "accounts" | "contacts", mapping: Record<string, string>): string | null {
  const used = new Set(Object.values(mapping));
  if (kind === "accounts") return used.has("name") ? null : "Map a column to Company name.";
  const ok = used.has("email") || used.has("fullName") || (used.has("firstName") && used.has("lastName"));
  return ok ? null : "Map a column to Email or to a name.";
}

const cell = (s: string | number) => {
  const t = String(s);
  return /[",\n\r;]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

/** CSV of row errors; the leading BOM lets Excel read UTF-8. */
export function errorsToCsv(errors: { row: number; message: string }[]): string {
  return "\uFEFF" + ["row,message", ...errors.map((e) => `${e.row},${cell(e.message)}`)].join("\r\n") + "\r\n";
}

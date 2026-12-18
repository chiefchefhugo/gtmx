/**
 * CSV export helpers with formula-injection protection (OWASP "CSV injection").
 * A cell that starts with = + - @ TAB or CR could run as a formula in Excel; prefix it with an apostrophe.
 * Every CSV export in GTMx should go through `toCsv`.
 */
const DANGEROUS = /^[=+\-@\t\r]/;

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let s = value instanceof Date ? value.toISOString() : typeof value === "object" ? JSON.stringify(value) : String(value);
  // Plain numbers (e.g. -12.5) are safe and should stay numeric.
  if (DANGEROUS.test(s) && !(typeof value === "number" || /^-?\d+(\.\d+)?$/.test(s))) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: Record<string, unknown>[], columns?: string[]): string {
  const cols = columns ?? [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const lines = [cols.map(escapeCsvCell).join(","), ...rows.map((r) => cols.map((c) => escapeCsvCell(r[c])).join(","))];
  return lines.join("\r\n") + "\r\n";
}

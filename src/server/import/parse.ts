import Papa from "papaparse";
import ExcelJS from "exceljs";

export type ParsedSheet = { headers: string[]; rows: Record<string, string>[]; sheetName?: string };

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_ROWS = 50_000;

export class ImportFileError extends Error {}

/** Parse a CSV, TSV or Excel file into header-keyed string rows. */
export async function parseFile(data: ArrayBuffer | Uint8Array, filename: string): Promise<ParsedSheet> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.byteLength > MAX_FILE_BYTES) throw new ImportFileError("File is larger than 20 MB.");
  const ext = filename.toLowerCase().split(".").pop();
  if (ext === "xlsx" || ext === "xlsm") return parseXlsx(bytes);
  if (ext === "xls") throw new ImportFileError("Old .xls files are not supported. Save as .xlsx or .csv in Excel.");
  if (ext === "csv" || ext === "tsv" || ext === "txt") return parseCsv(decodeText(bytes));
  // Sniff: xlsx is a zip ("PK").
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return parseXlsx(bytes);
  return parseCsv(decodeText(bytes));
}

/** UTF-8 (with or without BOM), UTF-16 from Excel "Unicode text", or Windows-1252 from older Excel CSV exports. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export function parseCsv(text: string): ParsedSheet {
  const res = Papa.parse<string[]>(text.trim(), { delimiter: "", skipEmptyLines: "greedy" });
  const grid = res.data.map((r) => r.map((c) => (c ?? "").toString()));
  return fromGrid(grid);
}

async function parseXlsx(bytes: Uint8Array): Promise<ParsedSheet> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  } catch {
    throw new ImportFileError("Could not read this Excel file.");
  }
  // First worksheet that has at least two non-empty rows.
  const ws = wb.worksheets.find((w) => w.actualRowCount >= 2) ?? wb.worksheets[0];
  if (!ws) throw new ImportFileError("The workbook has no sheets.");
  const grid: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const out: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      out[col - 1] = cellText(cell.value);
    });
    grid.push(Array.from(out, (v) => v ?? ""));
  });
  return { ...fromGrid(grid), sheetName: ws.name };
}

function cellText(v: ExcelJS.CellValue): string {
  if (v == null) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
    if ("hyperlink" in v) return typeof v.text === "string" ? v.text : cellText(v.text as ExcelJS.CellValue) || v.hyperlink;
    if ("result" in v) return cellText(v.result as ExcelJS.CellValue);
    if ("error" in v) return "";
    return String(v);
  }
  return String(v);
}

/** First row with at least two non-empty cells is the header. Blank and duplicate headers get unique names. */
function fromGrid(grid: string[][]): ParsedSheet {
  const headerIdx = grid.findIndex((r) => r.filter((c) => c.trim()).length >= 2);
  if (headerIdx < 0) throw new ImportFileError("No header row found.");
  const seen = new Map<string, number>();
  const headers = grid[headerIdx].map((h, i) => {
    let name = h.trim().replace(/\s+/g, " ") || `Column ${i + 1}`;
    const n = seen.get(name) ?? 0;
    seen.set(name, n + 1);
    if (n) name = `${name} (${n + 1})`;
    return name;
  });
  const body = grid.slice(headerIdx + 1).filter((r) => r.some((c) => c.trim()));
  if (body.length > MAX_ROWS) throw new ImportFileError(`Too many rows (${body.length}). The limit is ${MAX_ROWS}.`);
  const rows = body.map((r) => {
    const o: Record<string, string> = {};
    headers.forEach((h, i) => (o[h] = (r[i] ?? "").trim()));
    return o;
  });
  return { headers, rows };
}

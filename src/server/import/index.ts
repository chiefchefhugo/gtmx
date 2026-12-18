import type { ImportPreview } from "@/lib/types";
import { parseFile } from "./parse";
import { fieldsFor, suggestMapping, type ImportKind } from "./mapping";

export { parseFile, ImportFileError, MAX_FILE_BYTES, MAX_ROWS } from "./parse";
export { runImport, importAccounts, importContacts, listImportJobs } from "./commit";
export { suggestMapping, fieldsFor, ACCOUNT_FIELDS, CONTACT_FIELDS, IGNORE, EXTRA } from "./mapping";
export type { ImportKind } from "./mapping";

/** Guess whether a sheet is accounts or contacts from its headers. */
export function guessKind(headers: string[]): ImportKind {
  const m = suggestMapping(headers, "contacts");
  const v = Object.values(m);
  return v.includes("email") || v.includes("firstName") || v.includes("title") ? "contacts" : "accounts";
}

export async function previewFile(data: ArrayBuffer, filename: string, kind?: ImportKind): Promise<ImportPreview> {
  const sheet = await parseFile(data, filename);
  const k = kind ?? guessKind(sheet.headers);
  return {
    kind: k,
    filename,
    headers: sheet.headers,
    sample: sheet.rows.slice(0, 5),
    totalRows: sheet.rows.length,
    suggestedMapping: suggestMapping(sheet.headers, k),
    targetFields: fieldsFor(k).map(({ key, label, required }) => ({ key, label, required })),
  };
}

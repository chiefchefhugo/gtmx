import { z } from "zod";
import { getDb } from "@/server/db/client";
import { HttpError, json, route } from "@/server/http";
import { ImportFileError, parseFile, runImport, listImportJobs } from "@/server/import";
import { readUpload } from "../_form";

export const dynamic = "force-dynamic";

const Mapping = z.record(z.string(), z.string());

/**
 * POST multipart: file, kind=accounts|contacts, mapping=JSON {header: fieldKey | "" | "extra"}.
 * The client re-sends the file it previewed, so the server keeps no upload state.
 */
export const POST = route(async (req) => {
  const { form, file, data } = await readUpload(req);
  const kind = z.enum(["accounts", "contacts"]).safeParse(form.get("kind"));
  if (!kind.success) throw new HttpError(400, "kind must be accounts or contacts");
  let mapping: Record<string, string>;
  try {
    mapping = Mapping.parse(JSON.parse(String(form.get("mapping") ?? "")));
  } catch {
    throw new HttpError(400, "mapping must be a JSON object of column -> field");
  }
  let rows;
  try {
    rows = (await parseFile(data, file.name)).rows;
  } catch (e) {
    if (e instanceof ImportFileError) throw new HttpError(422, e.message);
    throw e;
  }
  try {
    const result = await runImport(await getDb(), kind.data, rows, mapping, file.name);
    return json(result, { status: 201 });
  } catch (e) {
    const msg = (e as Error).message;
    if (/^(Map a column|Unknown target field)/.test(msg)) throw new HttpError(400, msg);
    throw e;
  }
});

/** GET: recent import history. */
export const GET = route(async () => json(await listImportJobs(await getDb())));

import { z } from "zod";
import { HttpError, json, route } from "@/server/http";
import { ImportFileError, previewFile } from "@/server/import";
import { readUpload } from "../_form";

export const dynamic = "force-dynamic";

/**
 * POST multipart: file (+ optional kind=accounts|contacts).
 * Returns headers, 5 sample rows, row count and a suggested column mapping. Nothing is saved.
 */
export const POST = route(async (req) => {
  const { form, file, data } = await readUpload(req);
  const kind = z.enum(["accounts", "contacts"]).optional().parse(form.get("kind") ?? undefined);
  try {
    return json(await previewFile(data, file.name, kind));
  } catch (e) {
    if (e instanceof ImportFileError) throw new HttpError(422, e.message);
    throw e;
  }
});

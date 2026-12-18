import { HttpError } from "@/server/http";
import { MAX_FILE_BYTES } from "@/server/import";

/** Reads the uploaded file from multipart form data ("file" field). */
export async function readUpload(req: Request): Promise<{ form: FormData; file: File; data: ArrayBuffer }> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_FILE_BYTES + 64 * 1024) throw new HttpError(413, "File is larger than 20 MB.");
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new HttpError(400, "Send the file as multipart/form-data in a field named \"file\".");
  }
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "Missing \"file\".");
  if (file.size > MAX_FILE_BYTES) throw new HttpError(413, "File is larger than 20 MB.");
  return { form, file, data: await file.arrayBuffer() };
}

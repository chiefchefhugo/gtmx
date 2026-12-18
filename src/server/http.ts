import { z } from "zod";

/** Error with an HTTP status, mapped to a JSON response by `route()`. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/** JSON response. Dates serialise as ISO strings. */
export function json<T>(data: T, init?: ResponseInit): Response {
  return Response.json(data, init);
}

export function error(status: number, message: string, details?: unknown): Response {
  return Response.json({ error: message, ...(details !== undefined ? { details } : {}) }, { status });
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string | null | undefined): s is string => !!s && UUID_RE.test(s);

/** Throws a 404 when the id is not a UUID (avoids a Postgres cast error). */
export function requireUuid(s: string, what = "Not found"): string {
  if (!isUuid(s)) throw new HttpError(404, what);
  return s;
}

function issues(err: z.ZodError) {
  return err.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
}

export async function parseJson<S extends z.ZodType>(req: Request, schema: S): Promise<z.output<S>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new HttpError(400, "Request body must be valid JSON");
  }
  const r = schema.safeParse(raw);
  if (!r.success) throw new HttpError(400, "Invalid request body", issues(r.error));
  return r.data;
}

/** Parses the query string; empty values are treated as absent. */
export function parseQuery<S extends z.ZodType>(url: string | URL, schema: S): z.output<S> {
  const u = typeof url === "string" ? new URL(url, "http://localhost") : url;
  const obj: Record<string, string> = {};
  for (const [k, v] of u.searchParams) if (v !== "") obj[k] = v;
  const r = schema.safeParse(obj);
  if (!r.success) throw new HttpError(400, "Invalid query", issues(r.error));
  return r.data;
}

/** Query-string boolean: "true"/"1" and "false"/"0". */
export const qBool = z.enum(["true", "false", "1", "0"]).transform((v) => v === "true" || v === "1");

/** Wraps a route handler: HttpError -> JSON error, anything else -> generic 500. */
export function route<Ctx = unknown>(handler: (req: Request, ctx: Ctx) => Promise<Response> | Response) {
  return async (req: Request, ctx: Ctx): Promise<Response> => {
    try {
      return await handler(req, ctx);
    } catch (e) {
      if (e instanceof HttpError) return error(e.status, e.message, e.details);
      console.error("[api] unhandled error", req.method, req.url, e);
      return error(500, "Internal server error");
    }
  };
}

export type IdCtx = { params: Promise<{ id: string }> };

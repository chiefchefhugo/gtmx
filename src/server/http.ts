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

/**
 * review: what an unhandled error may put in the logs. Drizzle query errors carry every bound parameter
 * (emails, notes, message bodies) and Postgres errors a "detail" with key values; request-link URLs carry
 * a secret token. Keep the SQL text, the error codes and the stack frames, nothing else.
 */
export function logError(e: unknown): Record<string, unknown> {
  if (!(e instanceof Error)) return { error: typeof e };
  const cut = (m: string) => m.split("\nparams:")[0].slice(0, 2000);
  const cause = e.cause as { code?: unknown; message?: unknown; constraint?: unknown; constraint_name?: unknown } | undefined;
  return {
    name: e.name,
    message: cut(e.message),
    ...(cause && typeof cause === "object"
      ? { cause: { code: cause.code, constraint: cause.constraint ?? cause.constraint_name, message: typeof cause.message === "string" ? cause.message.slice(0, 300) : undefined } }
      : {}),
    stack: e.stack?.split("\n").filter((l) => /^\s+at /.test(l)).slice(0, 8).join("\n"),
  };
}

/** The request path for logs, without the query string or request-link tokens. */
export function logPath(url: string): string {
  try {
    return new URL(url).pathname.replace(/^(\/api\/requests\/|\/r\/)[^/]+/, "$1[token]");
  } catch {
    return "?";
  }
}

/** Wraps a route handler: HttpError -> JSON error, anything else -> generic 500. */
export function route<Ctx = unknown>(handler: (req: Request, ctx: Ctx) => Promise<Response> | Response) {
  return async (req: Request, ctx: Ctx): Promise<Response> => {
    try {
      return await handler(req, ctx);
    } catch (e) {
      if (e instanceof HttpError) return error(e.status, e.message, e.details);
      console.error("[api] unhandled error", req.method, logPath(req.url), logError(e));
      return error(500, "Internal server error");
    }
  };
}

export type IdCtx = { params: Promise<{ id: string }> };

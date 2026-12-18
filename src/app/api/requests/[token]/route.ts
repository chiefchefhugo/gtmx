import { z } from "zod";
import { getDb } from "@/server/db/client";
import { HttpError, json, parseJson, route } from "@/server/http";
import { getTeammateByToken, REQUEST_CONTEXT_MAX, REQUEST_WHAT_MAX, submitRequest } from "@/server/queries/team";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ token: string }> };

/** Public, no-login endpoint. Only ever reveals the teammate's name. */
export const GET = route<Ctx>(async (_req, { params }) => {
  const tm = await getTeammateByToken(await getDb(), (await params).token);
  if (!tm) throw new HttpError(404, "Not found");
  return json({ teammate: { name: tm.name } });
});

const Body = z.object({
  accountName: z.string().trim().max(300).optional(),
  accountId: z.uuid().optional(),
  contactName: z.string().trim().max(200).optional(),
  what: z.string().trim().min(1).max(REQUEST_WHAT_MAX),
  context: z.string().max(REQUEST_CONTEXT_MAX).optional(),
  dueDate: z.coerce.date().optional(),
});

export const POST = route<Ctx>(async (req, { params }) => {
  const token = (await params).token;
  const db = await getDb();
  if (!(await getTeammateByToken(db, token))) throw new HttpError(404, "Not found");
  const b = await parseJson(req, Body);
  await submitRequest(db, token, b);
  return json({ ok: true }, { status: 201 });
});

import { z } from "zod";
import { getDb } from "@/server/db/client";
import * as S from "@/server/db/schema";
import { HttpError, json, parseJson, requireUuid, route, type IdCtx } from "@/server/http";
import { updateTask } from "@/server/queries/tasks";

export const dynamic = "force-dynamic";

const Patch = z
  .object({
    type: z.enum(S.taskType.enumValues),
    title: z.string().trim().min(1).max(500),
    context: z.string().max(4000).nullable(),
    dueAt: z.coerce.date().nullable(),
    accountId: z.uuid().nullable(),
    contactId: z.uuid().nullable(),
    status: z.enum(S.taskStatus.enumValues),
    snoozedUntil: z.coerce.date().nullable(),
  })
  .partial()
  .strict();

export const PATCH = route<IdCtx>(async (req, { params }) => {
  const id = requireUuid((await params).id);
  const patch = await parseJson(req, Patch);
  const row = await updateTask(await getDb(), id, patch);
  if (!row) throw new HttpError(404, "Task not found");
  return json(row);
});

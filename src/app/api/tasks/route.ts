import { z } from "zod";
import { getDb } from "@/server/db/client";
import * as S from "@/server/db/schema";
import { json, parseJson, parseQuery, route } from "@/server/http";
import { createTask, listTasks } from "@/server/queries/tasks";

export const dynamic = "force-dynamic";

const Query = z.object({
  status: z.enum(S.taskStatus.enumValues).optional(),
  type: z.enum(S.taskType.enumValues).optional(),
  accountId: z.uuid().optional(),
  fromTeammateId: z.uuid().optional(),
  dueBefore: z.coerce.date().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

export const GET = route(async (req) => {
  const q = parseQuery(req.url, Query);
  return json({ items: await listTasks(await getDb(), q) });
});

const Create = z.object({
  type: z.enum(S.taskType.enumValues).default("follow_up"),
  title: z.string().trim().min(1).max(500),
  context: z.string().max(4000).nullish(),
  dueAt: z.coerce.date().nullish(),
  accountId: z.uuid().nullish(),
  contactId: z.uuid().nullish(),
  fromTeammateId: z.uuid().nullish(),
  source: z.enum(["app", "voice"]).default("app"),
});

export const POST = route(async (req) => {
  const b = await parseJson(req, Create);
  return json(await createTask(await getDb(), b), { status: 201 });
});

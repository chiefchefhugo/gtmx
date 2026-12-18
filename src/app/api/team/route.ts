import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseJson, route } from "@/server/http";
import { TeammateFields } from "../_lib/schemas";
import { createTeammate, listTeammates } from "@/server/queries/team";

export const dynamic = "force-dynamic";

export const GET = route(async () => json({ items: await listTeammates(await getDb()) }));


const Create = z.object({
  ...TeammateFields,
  isMe: TeammateFields.isMe.optional(),
  isKeyPerson: TeammateFields.isKeyPerson.optional(),
  calendarAccess: TeammateFields.calendarAccess.optional(),
});

export const POST = route(async (req) => {
  const b = await parseJson(req, Create);
  return json(await createTeammate(await getDb(), b), { status: 201 });
});

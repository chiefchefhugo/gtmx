import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb } from "@/server/db/client";
import * as S from "@/server/db/schema";
import { HttpError, json, parseJson, route } from "@/server/http";
import { OppFields } from "../_lib/schemas";
import { createOpportunity } from "@/server/queries/pipeline";

export const dynamic = "force-dynamic";


const Create = z.object({ accountId: z.uuid(), ...OppFields, stage: OppFields.stage.optional() });

export const POST = route(async (req) => {
  const b = await parseJson(req, Create);
  const db = await getDb();
  const [a] = await db.select({ id: S.accounts.id }).from(S.accounts).where(eq(S.accounts.id, b.accountId));
  if (!a) throw new HttpError(400, "Unknown accountId");
  return json(await createOpportunity(db, b), { status: 201 });
});

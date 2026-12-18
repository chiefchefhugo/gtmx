import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseJson, requireUuid, route, type IdCtx } from "@/server/http";
import { eraseContact, exportContact } from "@/server/privacy/contact";

export const dynamic = "force-dynamic";

/** Export one person's data as a JSON download. */
export const GET = route<IdCtx>(async (_req, { params }) => {
  const id = requireUuid((await params).id);
  const data = await exportContact(await getDb(), id);
  return new Response(JSON.stringify(data, null, 2), {
    headers: { "content-type": "application/json", "content-disposition": `attachment; filename="gtmx-contact-${id.slice(0, 8)}.json"` },
  });
});

/** Erase one person. Body: { confirm: "<their full name>" }. */
export const DELETE = route<IdCtx>(async (req, { params }) => {
  const id = requireUuid((await params).id);
  const b = await parseJson(req, z.object({ confirm: z.string() }));
  return json(await eraseContact(await getDb(), id, b.confirm));
});

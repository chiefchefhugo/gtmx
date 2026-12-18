import { z } from "zod";
import { getDb } from "@/server/db/client";
import { HttpError, json, parseJson, requireUuid, route, type IdCtx } from "@/server/http";
import { updateDraft } from "@/server/drafting/pipeline";
import { getDraft } from "@/server/drafting/queries";

export const dynamic = "force-dynamic";

export const GET = route<IdCtx>(async (_req, { params }) => {
  const id = requireUuid((await params).id, "Draft not found");
  const d = await getDraft(await getDb(), id);
  if (!d) throw new HttpError(404, "Draft not found");
  return json(d);
});

/** Save edits (re-runs the quality gate), restore a version, mark ready, or discard. */
export const PATCH = route<IdCtx>(async (req, { params }) => {
  const id = requireUuid((await params).id, "Draft not found");
  const b = await parseJson(
    req,
    z.object({
      subject: z.string().max(300).nullish(),
      text: z.string().max(20_000).optional(),
      channel: z.enum(["email", "linkedin", "call"]).optional(),
      language: z.enum(["en", "fi"]).optional(),
      angle: z.string().max(40).nullish(),
      ready: z.boolean().optional(),
      status: z.enum(["draft", "discarded"]).optional(),
      restoreVersionId: z.uuid().optional(),
    }),
  );
  const d = await updateDraft(await getDb(), id, b);
  if (!d) throw new HttpError(404, "Draft not found");
  return json({ draft: d });
});

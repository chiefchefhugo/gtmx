import { z } from "zod";
import { getDb } from "@/server/db/client";
import { HttpError, json, parseJson, route } from "@/server/http";
import { recordSuggestionFeedback } from "@/server/scoring/signals";

export const dynamic = "force-dynamic";

const Body = z.object({ contactId: z.uuid(), kind: z.enum(["not_relevant", "snooze"]) });

/** "Not relevant" holds the person for 90 days and down-weights similar people; "snooze" holds for a week. */
export const POST = route(async (req) => {
  const b = await parseJson(req, Body);
  const entry = await recordSuggestionFeedback(await getDb(), b.contactId, b.kind);
  if (!entry) throw new HttpError(404, "Contact not found");
  return json(entry, { status: 201 });
});

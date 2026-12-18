import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseJson, route } from "@/server/http";
import { generateDraft } from "@/server/drafting/pipeline";
import { listDrafts } from "@/server/drafting/queries";

export const dynamic = "force-dynamic";

/** Drafts grouped for the studio: needsReview, ready, sent (this week). */
export const GET = route(async () => json(await listDrafts(await getDb())));

/**
 * Create a draft for a contact, or regenerate an existing one (`draftId`) as a new version.
 * Grounded input is assembled from the database, the AI layer drafts, and the quality gate
 * (unique opening, fact in the first two sentences, no clichés) retries once before returning.
 */
export const POST = route(async (req) => {
  const b = await parseJson(
    req,
    z
      .object({
        contactId: z.uuid().optional(),
        draftId: z.uuid().optional(),
        channel: z.enum(["email", "linkedin", "call"]).optional(),
        language: z.enum(["en", "fi"]).optional(),
        angle: z.string().max(40).nullish(),
        steer: z.string().max(1000).optional(),
        slots: z.array(z.string().max(80)).max(6).optional(),
        /** stream: inbound. Interaction id of the unanswered email this follows up. */
        replyTo: z.uuid().optional(),
      })
      .refine((v) => v.contactId || v.draftId, { message: "contactId or draftId is required" }),
  );
  const out = await generateDraft(await getDb(), { ...b, angle: b.angle === "auto" ? null : b.angle });
  if (out.status !== "ok") return json(out, { status: 422 });
  return json(out, { status: b.draftId ? 200 : 201 });
});

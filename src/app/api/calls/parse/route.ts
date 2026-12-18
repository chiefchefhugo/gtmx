import { z } from "zod";
import { json, parseJson, route } from "@/server/http";
import { parseCallTranscript } from "@/server/calls/parse";

export const dynamic = "force-dynamic";

const Body = z.object({ transcript: z.string().trim().min(1).max(20000) });

/** Transcript to a proposed structured call note. Nothing is saved. */
export const POST = route(async (req) => {
  const { transcript } = await parseJson(req, Body);
  return json(parseCallTranscript(transcript));
});

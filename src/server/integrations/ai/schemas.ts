import { z } from "zod";

/**
 * Model output schemas. They double as the structured-output JSON schema sent
 * to the API (via the SDK's zodOutputFormat) and as the validator applied to
 * what comes back. Keep them flat and fully required: structured outputs are
 * most reliable that way, and "n/a" is an empty string or empty array.
 */

export const CATEGORIES = [
  "first_touch",
  "follow_up",
  "reply_positive",
  "reply_neutral",
  "objection",
  "referral",
  "not_now",
  "unsubscribe",
  "out_of_office",
  "meeting_logistics",
  "other",
] as const;

export const OBJECTIONS = ["none", "timing", "budget", "incumbent_vendor", "no_need", "wrong_person", "other"] as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD");

export const classificationSchema = z.object({
  category: z.enum(CATEGORIES),
  objectionType: z.enum(OBJECTIONS),
  datesMentioned: z.array(z.object({ date: isoDate, phrase: z.string() })),
  peopleMentioned: z.array(z.object({ name: z.string(), role: z.string(), email: z.string() })),
  summary: z.string(),
  language: z.enum(["en", "fi", "other"]),
  confidence: z.number(),
});
export type ClassificationJson = z.infer<typeof classificationSchema>;

export const draftSchema = z.object({
  status: z.enum(["ok", "needs_research"]),
  subject: z.string(),
  body: z.string(),
  angleUsed: z.string(),
  factIds: z.array(z.string()),
  pastInteractionsReferenced: z.array(z.string()),
  noteForSeller: z.string(),
  missing: z.array(z.string()),
});
export type DraftJson = z.infer<typeof draftSchema>;

export const styleCardSchema = z.object({ card: z.string() });

export const researchBriefSchema = z.object({
  status: z.enum(["ok", "needs_research"]),
  text: z.string(),
  pitchAngle: z.string(),
  factIds: z.array(z.string()),
  missing: z.array(z.string()),
});
export type ResearchBriefJson = z.infer<typeof researchBriefSchema>;

import type { DraftQuality, DraftSource } from "@/server/db/schema";
import type { ComposeContext, DraftListRow, DraftGroups } from "@/server/drafting/queries";

export type { ComposeContext, DraftListRow, DraftGroups, DraftQuality };

/** Draft as the client sees it (dates as ISO strings). */
export type DraftDTO = {
  id: string;
  contactId: string | null;
  accountId: string | null;
  status: "draft" | "sent" | "discarded";
  channel: "email" | "linkedin" | "call" | "meeting" | "note";
  language: "en" | "fi" | "sv" | "other";
  angle: string | null;
  subject: string | null;
  text: string;
  finalText: string | null;
  sources: DraftSource[];
  quality: DraftQuality | null;
  /** "simulated" for the offline writer (voice stream). */
  model?: string | null;
  readyAt: string | null;
  updatedAt: string;
  createdAt: string;
};

export type VersionDTO = {
  id: string;
  n: number;
  kind: string;
  channel: string;
  language: string;
  angle: string | null;
  steer: string | null;
  subject: string | null;
  text: string;
  quality: DraftQuality | null;
  noteForSeller: string | null;
  createdAt: string;
};

/** Server -> client: Dates become ISO strings, exactly like the JSON API. */
export const toDTO = <T,>(v: unknown): T => JSON.parse(JSON.stringify(v)) as T;

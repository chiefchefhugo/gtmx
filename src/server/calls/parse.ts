import { extractKeyDates } from "../intelligence/dates";
import type { ParsedCall, CallOutcome } from "./types";

/**
 * Transcript to structured call note: deterministic heuristics in English and Finnish.
 * (An AI path through getAi(db) can replace this later; the output shape stays.)
 */

const VOICEMAIL = /\b(voice\s?mail|left (?:a |him a |her a )?(?:message|vm)|answering machine|answerphone)\b|puhelinvastaaja|vastaaja|jätin viestin/i;
const NO_ANSWER = /\b(no answer|not answer|didn'?t (?:pick up|answer)|did not (?:pick up|answer)|didn'?t get through|unavailable|engaged tone|busy tone|wasn'?t available)\b|ei vastannut|ei vastaa|ei tavoitettu/i;
const BOOKED =
  /\b(booked|agreed to meet|agreed a (?:meeting|call)|set up a (?:meeting|call)|scheduled (?:a |the )?(?:meeting|call|demo)|meeting (?:is )?(?:on|set|confirmed)|(?:he|she|they) (?:will|can) meet|let'?s meet|calendar invite)\b|tapaaminen sovittu|sovimme (?:tapaamisen|palaverin)|sovittiin (?:tapaaminen|palaveri)|varasin (?:tapaamisen|ajan)/i;
const PROPOSAL = /\b(proposal|quote|pricing|price list|offer)\b|\btarjous|\bhinnoittelu/i;
const INTEREST = /\b(interested|keen|wants (?:a )?(?:demo|to see)|open to|evaluating|looking for|budget (?:is )?approved)\b|\bkiinnostu|\bkiinnostunut|\barvioi/i;
const NEXT_CUE =
  /\b(next step|follow[- ]?up|i(?:'ll| will| need to| should)|let me|send (?:over|him|her|them|a|the|across)?|will send|call (?:him |her |them )?back|ring back|check with|circle back|intro(?:duce)?|share)\b|seuraava askel|lähetän|soitan|palaan|otan yhteyttä|lähetä/i;

const clean = (t: string) => t.replace(/\s+/g, " ").trim();

function sentences(t: string): string[] {
  return clean(t)
    .split(/(?<=[.!?])\s+(?=[A-ZÅÄÖ0-9"'])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function detectOutcome(text: string): CallOutcome {
  if (BOOKED.test(text)) return "meeting_booked";
  if (VOICEMAIL.test(text)) return "voicemail";
  if (NO_ANSWER.test(text)) return "no_answer";
  return "connected";
}

/** "at 14:30", "at 3pm", "klo 14", "klo 14.30" to HH:MM (24h). */
export function extractTime(text: string): string | null {
  const m = /\b(?:at|@|klo)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\b/i.exec(text);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  const ap = m[3]?.toLowerCase();
  if (ap === "pm" && h < 12) h += 12;
  if (ap === "am" && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

function oneLine(s: string, max: number): string {
  const t = clean(s);
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  return cut.slice(0, cut.lastIndexOf(" ") > 40 ? cut.lastIndexOf(" ") : max - 1).trimEnd() + "…";
}

export function parseCallTranscript(transcript: string, now: Date = new Date()): ParsedCall {
  const text = clean(transcript);
  const outcome = detectOutcome(text);
  const sents = sentences(text);

  const summary = oneLine(sents.slice(0, 2).join(" ") || text, 280);

  // Next step: the last sentence with an action cue (people state the plan at the end).
  const cued = sents.filter((s) => NEXT_CUE.test(s));
  const raw = cued.length ? cued[cued.length - 1].replace(/^(?:then\s+)?i(?:'ll| will)\s+/i, "").replace(/[.!\s]+$/, "") : "";
  const nextStep = raw ? oneLine(raw.charAt(0).toUpperCase() + raw.slice(1), 200) : null;

  const dates = extractKeyDates(text, now);
  const first = dates[0] ?? null;

  let keyDate: ParsedCall["keyDate"] = null;
  let meeting: ParsedCall["meeting"] = null;
  if (outcome === "meeting_booked") {
    if (first) meeting = { date: first.date, time: extractTime(text) };
  } else if (first) {
    keyDate = first;
  }

  let stage: ParsedCall["stage"] = null;
  if (outcome === "meeting_booked") stage = "booked";
  else if (outcome === "connected") {
    if (PROPOSAL.test(text)) stage = "proposal";
    else if (INTEREST.test(text) && !/not interested|ei kiinnosta/i.test(text)) stage = "opportunity";
  }

  return { outcome, summary, nextStep, keyDate, meeting, stage };
}

/** Local Europe/London wall time to a UTC Date (handles GMT/BST). */
export function londonToUtc(date: string, time: string | null): Date {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = (time ?? "10:00").split(":").map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", timeZoneName: "shortOffset" }).formatToParts(new Date(guess));
  const off = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = /GMT([+-]\d+)?/.exec(off);
  const hours = m?.[1] ? Number(m[1]) : 0;
  return new Date(guess - hours * 3_600_000);
}

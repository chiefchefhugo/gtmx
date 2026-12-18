/**
 * What a sent message used (opener type, angle, proof point, call to action,
 * phrases), stored in message_fingerprints so later drafts avoid repeating it.
 * Rule-based for now; the intelligence layer can replace it with the same shape.
 */
import { coreText, opening, sentences } from "./gate";

export type Fingerprint = {
  openerType: string;
  angle: string | null;
  proofPoint: string | null;
  callToAction: string | null;
  phrases: string[];
};

export function openerType(first: string): string {
  const s = first.toLowerCase();
  if (/\?$/.test(first.trim())) return "question";
  if (/(last (spoke|exchange|call|week)|when we (spoke|met)|following our|viime|keskustelumme|jatkoa)/.test(s)) return "reference";
  if (/(mandate|deadline|from \d|applies from|takes effect|velvoite|alkaa)/.test(s)) return "deadline";
  if (/(colleague|recommended|suggested|kollega|suositteli)/.test(s)) return "referral";
  return "observation";
}

export function fingerprint(text: string, angle: string | null): Fingerprint {
  const all = sentences(coreText(text));
  const first = all[0] ?? "";
  const cta = [...all].reverse().find((s) => s.trim().endsWith("?")) ?? null;
  const proof = all.slice(1).find((s) => /\d/.test(s) && s !== cta) ?? null;
  const phrases = [opening(text, 2), cta, proof].filter((x): x is string => !!x && x.length > 0).map((x) => x.slice(0, 300));
  return { openerType: openerType(first), angle: angle ?? null, proofPoint: proof?.slice(0, 300) ?? null, callToAction: cta?.slice(0, 300) ?? null, phrases };
}

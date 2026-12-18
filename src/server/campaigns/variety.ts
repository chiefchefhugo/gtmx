/**
 * Variety guard across one campaign, pure. Reuses the quality gate's similarity: no two drafts
 * in a campaign may open alike, and the same proof point may not appear in drafts written
 * back to back. Each draft is still checked against sent mail by the normal gate.
 */
import { fingerprint } from "../drafting/fingerprint";
import { maxSimilarity, opening, similarityThreshold, shingles, jaccard } from "../drafting/gate";

export type VarietyPeer = { position: number; text: string };

export type VarietyResult = {
  ok: boolean;
  openingSimilarity: number;
  /** Queue position of the draft this one opens like, when it does. */
  clashPosition: number | null;
  proofRepeat: boolean;
  reasons: string[];
};

/** Proof point of a draft: the fingerprint's numbered claim after the opening. */
export const proofOf = (text: string) => fingerprint(text, null).proofPoint;

export function sameProof(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  return jaccard(shingles(a, 2), shingles(b, 2)) >= 0.6;
}

/**
 * @param peers  the campaign's other drafts (any order)
 * @param previous  the drafts written just before this one, newest first (for the proof point rule)
 */
export function checkVariety(text: string, peers: VarietyPeer[], previous: string[] = [], o: { threshold?: number; window?: number } = {}): VarietyResult {
  const threshold = o.threshold ?? similarityThreshold();
  const open = opening(text, 2);
  const others = peers.map((p) => opening(p.text, 2) || p.text);
  const sim = maxSimilarity(open, others);
  const clash = sim.score >= threshold;
  const proof = proofOf(text);
  const proofRepeat = previous.slice(0, o.window ?? 1).some((p) => sameProof(proof, proofOf(p)));
  const reasons: string[] = [];
  if (clash) reasons.push(`Opens like draft ${peers[sim.index].position} in this campaign (${Math.round(sim.score * 100)}%)`);
  if (proofRepeat) reasons.push("Uses the same proof point as the draft before it");
  return {
    ok: !clash && !proofRepeat,
    openingSimilarity: Math.round(sim.score * 1000) / 1000,
    clashPosition: clash ? peers[sim.index].position : null,
    proofRepeat,
    reasons,
  };
}

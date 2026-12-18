import { eq } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { loadFitAccount, scoreProduct, tokens } from "./fit";

export type ObjectionType = "timing" | "budget" | "incumbent_vendor" | "no_need" | "wrong_person" | "other";

const PATTERNS: Record<Exclude<ObjectionType, "other">, RegExp> = {
  timing: /timing|not now|later|next (year|quarter)|priorit|bandwidth|busy|too early|after/i,
  budget: /budget|cost|price|pricing|expensive|roi|afford|cheap/i,
  incumbent_vendor: /incumbent|already (have|use|work)|existing|current (vendor|provider|supplier)|competitor|switch|locked|contract|vendor/i,
  no_need: /no need|don'?t need|not relevant|not a priority|fine as|works for us|why |manual|in-?house|already handled/i,
  wrong_person: /wrong person|not my|who (handles|owns)|forward|someone else|not responsible|owner/i,
};

export type ObjectionAnswerHit = { productId: string; productName: string; objection: string; answer: string; score: number; isExample: boolean };

/** Does this stored objection text belong to the classifier's type? "other" matches anything. */
export function matchesType(objection: string, type: string): boolean {
  const t = type.toLowerCase() as ObjectionType;
  if (t === "other") return true;
  if (objection.toLowerCase().includes(t.replace(/_/g, " "))) return true;
  const re = PATTERNS[t as Exclude<ObjectionType, "other">];
  return re ? re.test(objection) : tokens(type).some((w) => objection.toLowerCase().includes(w));
}

/**
 * Answers from the product library for one objection type, best product for the account first.
 * Seeded examples sort last so real answers always win.
 */
export async function getObjectionAnswers(db: Db, type: string, accountId?: string | null, limit = 5): Promise<ObjectionAnswerHit[]> {
  const rows = await db.select().from(S.products).where(eq(S.products.isExample, false));
  const acc = accountId ? await loadFitAccount(db, accountId) : null;
  const hits: ObjectionAnswerHit[] = [];
  for (const p of rows) {
    const fit = acc ? scoreProduct(p, acc).score : 0;
    for (const o of p.objections) {
      if (o.answer.trim() && matchesType(o.objection, type)) {
        hits.push({ productId: p.id, productName: p.name, objection: o.objection, answer: o.answer, score: fit + (type !== "other" ? 1 : 0), isExample: p.isExample });
      }
    }
  }
  return hits.sort((a, b) => b.score - a.score || a.productName.localeCompare(b.productName)).slice(0, limit);
}

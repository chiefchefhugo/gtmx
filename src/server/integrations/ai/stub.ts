import type { AiProvider, Classification, ClassifyInput, DraftInput, DraftOutput } from "./types";

const MONTHS: Record<string, number> = {
  january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11,
  tammikuu: 0, helmikuu: 1, maaliskuu: 2, huhtikuu: 3, toukokuu: 4, kesäkuu: 5, heinäkuu: 6, elokuu: 7, syyskuu: 8, lokakuu: 9, marraskuu: 10, joulukuu: 11,
};

/** Rough month-phrase date finder: "in January" / "tammikuussa" -> 15th of the next such month. */
export function findReturnDates(text: string, now = new Date()): { date: string; phrase: string }[] {
  const out: { date: string; phrase: string }[] = [];
  const re = /\b(january|february|march|april|may|june|july|august|september|october|november|december|tammikuu|helmikuu|maaliskuu|huhtikuu|toukokuu|kesäkuu|heinäkuu|elokuu|syyskuu|lokakuu|marraskuu|joulukuu)\w*(?:\s+(20\d\d))?/gi;
  for (const m of text.matchAll(re)) {
    const month = MONTHS[m[1].toLowerCase()];
    let year = m[2] ? Number(m[2]) : now.getUTCFullYear();
    if (!m[2] && month < now.getUTCMonth()) year++;
    out.push({ date: new Date(Date.UTC(year, month, 15)).toISOString().slice(0, 10), phrase: m[0] });
  }
  return out;
}

function classifyRules(i: ClassifyInput): Classification {
  const t = `${i.subject}\n${i.uniqueBody}`.toLowerCase();
  const fi = /\b(kiitos|terveisin|hei|ystävällisin)\b/.test(t);
  const dates = findReturnDates(`${i.subject}\n${i.uniqueBody}`);
  let category: Classification["category"] = i.direction === "outbound" ? (i.previousSummaries.length ? "follow_up" : "first_touch") : "reply_neutral";
  let objectionType: Classification["objectionType"];
  if (i.direction === "inbound") {
    if (/automatic reply|out of office|poissa|lomalla/.test(t)) category = "out_of_office";
    else if (/unsubscribe|remove me|älkää lähettäkö/.test(t)) category = "unsubscribe";
    else if (/not now|get back to|later|come back|myöhemmin|palataan/.test(t) || dates.length) category = "not_now";
    else if (/already (have|use)|existing (vendor|provider)|nykyinen toimittaja/.test(t)) {
      category = "objection";
      objectionType = "incumbent_vendor";
    } else if (/budget|budjetti/.test(t)) {
      category = "objection";
      objectionType = "budget";
    } else if (/wrong person|colleague|kollega|right person/.test(t)) category = "referral";
    else if (/interested|sounds good|let's talk|happy to|kiinnostaa|sopii/.test(t)) category = "reply_positive";
  }
  const words = i.uniqueBody.replace(/\s+/g, " ").trim().split(" ").slice(0, 18).join(" ");
  return {
    direction: i.direction,
    category,
    objectionType,
    datesMentioned: dates,
    peopleMentioned: [],
    summary: words || i.subject,
    language: fi ? "fi" : "en",
    confidence: 0.75,
  };
}

/** Offline stand-in. Clearly marked so a stub draft is never mistaken for a real one. */
export const stubAi: AiProvider = {
  mode: "stub",
  async classify(input) {
    return classifyRules(input);
  },
  async draft(input: DraftInput): Promise<DraftOutput> {
    if (input.facts.length === 0) return { status: "needs_research", missing: ["No stored facts for this account yet"], model: "stub" };
    const fact = input.facts[0];
    const first = input.contactName.split(" ")[0];
    const fi = input.language === "fi";
    const product = input.products[0];
    const body = fi
      ? `Hei ${first},\n\n${fact.claim}\n\n${product ? `${product.name}: ${product.oneLiner}` : ""}\n\nSopisiko lyhyt puhelu${input.slots?.length ? ` esimerkiksi ${input.slots.slice(0, 2).join(" tai ")}` : ""}?\n\n[STUB-LUONNOS]`
      : `Hi ${first},\n\n${fact.claim}\n\n${product ? `${product.name}: ${product.oneLiner}` : ""}\n\nWould a short call work${input.slots?.length ? `, for example ${input.slots.slice(0, 2).join(" or ")}` : ""}?\n\n[STUB DRAFT]`;
    return {
      status: "ok",
      subject: fi ? "Lyhyt kysymys" : "Quick question",
      body,
      angleUsed: "stub",
      factIds: [fact.id],
      pastInteractionsReferenced: [],
      noteForSeller: "Stub draft: AI is not connected yet.",
      model: "stub",
    };
  },
};

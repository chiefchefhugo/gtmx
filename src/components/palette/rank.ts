/** Pure helpers for the command palette: ranking, recents, result mapping. */

export type PaletteKind = "account" | "contact" | "interaction" | "action" | "recent";

export type PaletteItem = {
  id: string;
  kind: PaletteKind;
  label: string;
  hint?: string | null;
  href: string;
  keywords?: string[];
};

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");

/**
 * Match score, 0 = no match.
 * 100 exact, 80 prefix, 60 word prefix, 40 substring, 20 every query word found somewhere, keywords count a little less.
 */
export function score(query: string, label: string, keywords: string[] = []): number {
  const q = norm(query).trim();
  if (!q) return 1;
  const l = norm(label);
  if (l === q) return 100;
  if (l.startsWith(q)) return 80;
  if (l.split(/[\s\-_/.,]+/).some((w) => w.startsWith(q))) return 60;
  if (l.includes(q)) return 40;
  const words = q.split(/\s+/);
  const hay = `${l} ${keywords.map(norm).join(" ")}`;
  if (words.every((w) => hay.includes(w))) return 20;
  if (keywords.some((k) => norm(k).startsWith(q))) return 30;
  return 0;
}

/** Filter and sort items by score (stable for ties, so declared order is the tiebreak). */
export function rankItems<T extends { label: string; keywords?: string[] }>(items: T[], query: string): T[] {
  return items
    .map((item, i) => ({ item, i, s: score(query, item.label, item.keywords) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.item);
}

/** Put a picked item first, drop duplicates by href, cap the list. */
export function pushRecent(list: PaletteItem[], item: PaletteItem, max = 6): PaletteItem[] {
  const keep: PaletteItem = { id: item.id, kind: "recent", label: item.label, hint: item.hint ?? null, href: item.href };
  return [keep, ...list.filter((r) => r.href !== item.href)].slice(0, max);
}

export function parseRecents(raw: string | null): PaletteItem[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v
      .filter((r) => r && typeof r.label === "string" && typeof r.href === "string" && r.href.startsWith("/"))
      .map((r) => ({ id: String(r.id ?? r.href), kind: "recent" as const, label: r.label, hint: typeof r.hint === "string" ? r.hint : null, href: r.href }))
      .slice(0, 6);
  } catch {
    return [];
  }
}

export type SearchHit =
  | { kind: "account"; id: string; title: string; subtitle: string | null }
  | { kind: "contact"; id: string; accountId: string | null; title: string; subtitle: string | null }
  | { kind: "interaction"; id: string; accountId: string | null; title: string; subtitle: string | null; at: string };

/** Map API hits to palette rows. The top contact also gets a "New draft" row. */
export function hitsToItems(hits: SearchHit[]): PaletteItem[] {
  const out: PaletteItem[] = [];
  let drafted = false;
  for (const h of hits) {
    if (h.kind === "account") out.push({ id: `a-${h.id}`, kind: "account", label: h.title, hint: h.subtitle, href: `/accounts/${h.id}` });
    else if (h.kind === "contact") {
      out.push({ id: `c-${h.id}`, kind: "contact", label: h.title, hint: h.subtitle, href: h.accountId ? `/accounts/${h.accountId}` : "/accounts" });
      if (!drafted) {
        drafted = true;
        out.push({ id: `d-${h.id}`, kind: "action", label: `New draft to ${h.title}`, hint: "Draft", href: `/drafts/new?contactId=${h.id}` });
      }
    } else out.push({ id: `i-${h.id}`, kind: "interaction", label: h.title, hint: h.subtitle, href: h.accountId ? `/accounts/${h.accountId}` : "/accounts" });
  }
  return out;
}

export const ACTIONS: PaletteItem[] = [
  { id: "act-draft", kind: "action", label: "New draft", hint: "Write a message", href: "/drafts/new", keywords: ["email", "write", "compose"] },
  { id: "act-followup", kind: "action", label: "Add follow-up", hint: "A task with a date", href: "#followup", keywords: ["task", "remind", "todo"] },
  { id: "act-import", kind: "action", label: "Import accounts", hint: "From CSV or Excel", href: "/import", keywords: ["upload", "csv", "xlsx"] },
  { id: "act-pipeline", kind: "action", label: "Go to Pipeline", hint: "Meetings to deals", href: "/pipeline", keywords: ["deals", "stages"] },
  { id: "act-today", kind: "action", label: "Go to Today", hint: "What to do next", href: "/" },
  { id: "act-accounts", kind: "action", label: "Go to Accounts", hint: "Companies and people", href: "/accounts" },
  { id: "act-team", kind: "action", label: "Go to Team", hint: "Requests by teammate", href: "/team" },
  { id: "act-briefs", kind: "action", label: "Go to Briefs", hint: "Updates for owners", href: "/briefs" },
  { id: "act-library", kind: "action", label: "Product library", hint: "What you sell", href: "/settings/library", keywords: ["products", "proof", "objections", "pitch"] },
  { id: "act-drivers", kind: "action", label: "Business drivers", hint: "What makes accounts buy now", href: "/settings/drivers", keywords: ["drivers", "key events", "why now", "deadlines", "mandates", "regulation", "presets"] },
  // stream: campaigns
  { id: "act-campaign", kind: "action", label: "New campaign", hint: "Reach a driver's accounts", href: "/campaigns/new", keywords: ["campaign", "sequence", "bulk", "outreach", "drivers", "audience"] },
  { id: "act-campaigns", kind: "action", label: "Go to Campaigns", hint: "Run sheets and results", href: "/campaigns", keywords: ["campaigns", "run sheet", "results"] },
  // end stream: campaigns
  { id: "act-settings", kind: "action", label: "Settings", hint: "Profile, mailbox, AI", href: "/settings", keywords: ["preferences", "config", "voice", "style", "budget"] },
];

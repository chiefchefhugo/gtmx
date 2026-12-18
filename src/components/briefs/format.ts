import type { OwnerBrief, BriefAccount } from "@/server/queries/briefs";

const day = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric" });
const short = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short" });

export const fmtDay = (iso: string) => day.format(new Date(iso));
export const fmtShort = (iso: string) => short.format(new Date(iso));

const STAGE: Record<string, string> = {
  booked: "Meeting booked",
  held: "Meeting held",
  opportunity: "Opportunity",
  proposal: "Proposal",
  won: "Won",
  lost: "Lost",
};
export const stageLabel = (s: string) => STAGE[s] ?? s;
const CHANNEL: Record<string, string> = { email: "Email", linkedin: "LinkedIn", call: "Call", meeting: "Meeting", note: "Note" };
export const channelLabel = (c: string) => CHANNEL[c] ?? c;
const REQ: Record<string, string> = { open: "Open", snoozed: "Snoozed", done: "Done" };
export const requestStatus = (s: string) => REQ[s] ?? s;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function periodLabel(b: OwnerBrief): string {
  return `${fmtDay(b.period.from)} to ${fmtDay(b.period.to)}`;
}

export function interactionLine(i: BriefAccount["interactions"][number]): string {
  const what = i.summary || i.subject || "(no subject)";
  const dir = i.direction === "inbound" ? "in" : i.direction === "outbound" ? "out" : "";
  return `${fmtShort(i.at)} ${channelLabel(i.channel)}${dir ? ` (${dir})` : ""}: ${what.replace(/\s+/g, " ").trim()}`;
}

function accountLines(a: BriefAccount, md: boolean): string[] {
  const b = md ? "- " : "  - ";
  const out: string[] = [];
  out.push(md ? `## ${a.name}` : a.name.toUpperCase());
  out.push(`Status: ${cap(a.status)}${a.hqCountry ? ` · ${a.hqCountry}` : ""}`);
  out.push("");
  out.push(md ? "**What happened**" : "What happened");
  if (a.interactions.length === 0) out.push(`${b}No logged contact in this period.`);
  for (const i of a.interactions) out.push(b + interactionLine(i));
  if (a.interactionCount > a.interactions.length) out.push(`${b}and ${a.interactionCount - a.interactions.length} more`);
  if (a.opportunities.length) {
    out.push("");
    out.push(md ? "**Meetings and opportunities**" : "Meetings and opportunities");
    for (const o of a.opportunities) {
      const parts = [stageLabel(o.stage)];
      if (o.meetingAt) parts.push(`meeting ${fmtShort(o.meetingAt)}`);
      if (o.changedInPeriod) parts.push(`stage changed ${fmtShort(o.updatedAt)}`);
      out.push(b + parts.join(", "));
    }
  }
  if (a.requests.length) {
    out.push("");
    out.push(md ? "**Requests from you**" : "Requests from you");
    for (const r of a.requests) out.push(`${b}${r.title} (${requestStatus(r.status)}${r.dueAt ? `, due ${fmtShort(r.dueAt)}` : ""})`);
  }
  out.push("");
  out.push(md ? "**Next steps**" : "Next steps");
  if (a.nextSteps.length === 0) out.push(`${b}None scheduled.`);
  for (const n of a.nextSteps) out.push(`${b}${n.title}${n.dueAt ? ` (${fmtShort(n.dueAt)})` : ""}`);
  return out;
}

function head(brief: OwnerBrief): string[] {
  return [`Account update for ${brief.owner.name}`, `${periodLabel(brief)} · ${brief.accounts.length} of ${brief.totalAccounts} accounts with news`];
}

/** Plain text for pasting into an email. */
export function briefToText(brief: OwnerBrief, preparedBy = "Hugo"): string {
  const first = brief.owner.name.split(/\s+/)[0];
  const lines = [`Hi ${first},`, "", ...head(brief).map((l, i) => (i === 0 ? l : l)), ""];
  if (brief.accounts.length === 0) lines.push("No activity on your accounts in this period.");
  brief.accounts.forEach((a, i) => {
    if (i > 0) lines.push("", "----------------------------------------", "");
    lines.push(...accountLines(a, false));
  });
  lines.push("", `Best,`, preparedBy);
  return lines.join("\n");
}

/** Markdown file for download. */
export function briefToMarkdown(brief: OwnerBrief, preparedBy = "Hugo"): string {
  const [title, sub] = head(brief);
  const lines = [`# ${title}`, "", `${sub}  `, `Prepared by ${preparedBy}`, ""];
  if (brief.accounts.length === 0) lines.push("No activity on your accounts in this period.");
  brief.accounts.forEach((a) => lines.push(...accountLines(a, true), ""));
  return lines.join("\n").trimEnd() + "\n";
}

export function briefFilename(brief: OwnerBrief): string {
  const slug = brief.owner.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "owner";
  return `brief-${slug}-${brief.period.from.slice(0, 10)}-${brief.period.to.slice(0, 10)}.md`;
}

/**
 * Campaign results, pure: what happened after each message went out. A reply is any inbound
 * message from the account after the send (out-of-office notes do not count); a meeting is a
 * meeting logged or an opportunity opened at the account after the send.
 */
import type { ItemState } from "./constants";

export type ResultItem = { accountId: string; contactId: string | null; country: string | null; state: ItemState; included: boolean; sentAt: Date | null };
export type ResultReply = { accountId: string; at: Date; category: string | null };
export type ResultMeeting = { accountId: string; at: Date; kind: "meeting" | "opportunity" };

export type CountryResult = { country: string | null; accounts: number; sent: number; replied: number; meetings: number };
export type Results = {
  total: number;
  sent: number;
  skipped: number;
  replied: number;
  meetings: number;
  opportunities: number;
  /** Replies per sent message, 0..1. */
  replyRate: number;
  byCountry: CountryResult[];
};

export function aggregateResults(items: ResultItem[], replies: ResultReply[], meetings: ResultMeeting[]): Results {
  const inQueue = items.filter((i) => i.included);
  const repliesBy = group(replies.filter((r) => r.category !== "out_of_office"), (r) => r.accountId);
  const meetingsBy = group(meetings, (m) => m.accountId);
  const countries = new Map<string | null, CountryResult>();
  let sent = 0;
  let replied = 0;
  let met = 0;
  let opps = 0;
  for (const i of inQueue) {
    const c = countries.get(i.country) ?? { country: i.country, accounts: 0, sent: 0, replied: 0, meetings: 0 };
    c.accounts++;
    if (i.state === "sent" && i.sentAt) {
      sent++;
      c.sent++;
      const after = (d: Date) => d.getTime() >= i.sentAt!.getTime();
      if ((repliesBy.get(i.accountId) ?? []).some((r) => after(r.at))) {
        replied++;
        c.replied++;
      }
      const m = (meetingsBy.get(i.accountId) ?? []).filter((x) => after(x.at));
      if (m.length) {
        met++;
        c.meetings++;
      }
      if (m.some((x) => x.kind === "opportunity")) opps++;
    }
    countries.set(i.country, c);
  }
  return {
    total: inQueue.length,
    sent,
    skipped: inQueue.filter((i) => i.state === "skipped").length,
    replied,
    meetings: met,
    opportunities: opps,
    replyRate: sent ? replied / sent : 0,
    byCountry: [...countries.values()].sort((a, b) => b.accounts - a.accounts || b.sent - a.sent || String(a.country).localeCompare(String(b.country))),
  };
}

function group<T>(xs: T[], key: (x: T) => string) {
  const m = new Map<string, T[]>();
  for (const x of xs) {
    const k = key(x);
    const a = m.get(k);
    if (a) a.push(x);
    else m.set(k, [x]);
  }
  return m;
}

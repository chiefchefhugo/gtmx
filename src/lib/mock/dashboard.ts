/**
 * Fixture data for the Today screen. Fictional companies and people only.
 * Used for offline UI work and tests; the app reads real data via view.ts.
 */

import type { TodayData } from "@/components/dashboard/view";

export const today: TodayData = {
  dateLabel: "Friday 18 December",
  dayNum: "18",
  weekday: "Friday",
  month: "December",
  greeting: "Good morning, Hugo. Four people are waiting on you, one of them late. One call today.",
  nextMove: null,
  stats: [
    { label: "Follow-ups due", short: "Due", value: 4, urgent: true },
    { label: "Team requests", short: "Team", value: 3 },
    { label: "Calls this week", short: "Calls", value: 5 },
    { label: "Meetings booked this quarter", short: "Booked", value: 12 },
  ],
  due: [
    {
      id: "d1",
      accountId: "nordvik-paper",
      when: "3 days late",
      overdue: true,
      big: "3",
      unit: "days late",
      who: "Mikko Laine",
      org: "Nordvik Paper",
      what: "No reply to the proposal follow-up. Try a call?",
      tag: "Overdue",
    },
    {
      id: "d2",
      accountId: "kallio-logistics",
      when: "4 Jan",
      overdue: false,
      big: "4",
      unit: "Jan",
      who: "Aino Virtanen",
      org: "Kallio Logistics Oy",
      what: "Said \u201ccome back to me in January 2027\u201d, after budget sign-off",
      tag: "Warm",
    },
    {
      id: "d3",
      accountId: "kivi-construction",
      when: "6 Jan",
      overdue: false,
      big: "6",
      unit: "Jan",
      who: "Sanna Heikkinen",
      org: "Kivi Construction Oy",
      what: "Send the Belgian mandate summary she asked for",
      tag: "Promised",
    },
    {
      id: "d4",
      accountId: "saaristo-foods",
      when: "12 Jan",
      overdue: false,
      big: "12",
      unit: "Jan",
      who: "Otto Lehtonen",
      org: "Saaristo Foods Oy",
      what: "Check in after their ERP go-live",
      tag: "Nurture",
    },
  ],
  suggestions: [
    {
      id: "s1",
      accountId: "tammi-industrial",
      signal: "Driver",
      org: "Tammi Industrial",
      who: "Laura Niemi, Head of AP",
      why: "German subsidiary must issue e-invoices from 2027. No contact in 5 months.",
    },
    {
      id: "s2",
      accountId: "halla-marine",
      signal: "New role",
      org: "Halla Marine",
      who: "Jussi Rantanen, CFO",
      why: "Started this month. The last CFO took a call with you in March.",
    },
    {
      id: "s3",
      accountId: "lumi-health",
      signal: "Opened twice",
      org: "Lumi Health Oy",
      who: "Emma Salo, Finance Director",
      why: "Opened your November email twice this week. A short nudge fits.",
    },
  ],
  team: [
    {
      id: "t1",
      initials: "JW",
      name: "James Whitfield",
      role: "Account owner",
      requests: [
        { id: "r1", accountId: "tammi-industrial", text: "Focus on Tammi Industrial this week", meta: "Due Fri · German entity, 2027 mandate" },
        { id: "r2", accountId: "halla-marine", text: "Try the new CFO at Halla Marine", meta: "Due Mon · came via the request link" },
      ],
    },
    {
      id: "t2",
      initials: "EK",
      name: "Elina Koski",
      role: "Account owner",
      requests: [{ id: "r3", accountId: "lumi-health", text: "Warm intro list for Lumi Health", meta: "Due 8 Jan" }],
    },
  ],
  calls: [
    { id: "c1", accountId: "kivi-construction", day: "Fri 18", title: "Intro call · Kivi Construction", meta: "10:00 · with James", who: "Sanna", isToday: true, hour: 10 },
    { id: "c2", accountId: "saaristo-foods", day: "Mon 21", title: "Discovery · Saaristo Foods", meta: "14:30 · Teams", who: "Otto", isToday: false, hour: 14.5 },
  ],
  pipeline: [
    { key: "booked", label: "Booked", hint: "Meeting in the diary", count: 6 },
    { key: "held", label: "Held", hint: "Call happened, no deal yet", count: 4 },
    { key: "opportunity", label: "Opportunity", hint: "Real interest shown", count: 3 },
    { key: "proposal", label: "Proposal", hint: "Offer sent", count: 2 },
    { key: "won", label: "Won", hint: "Signed", count: 1 },
  ],
  noReply: [], // stream: inbound
  review: [],
};

export const accountsById: Record<string, { name: string; country: string; owner: string }> = {
  "nordvik-paper": { name: "Nordvik Paper", country: "Finland", owner: "James Whitfield" },
  "kallio-logistics": { name: "Kallio Logistics Oy", country: "Finland", owner: "Elina Koski" },
  "kivi-construction": { name: "Kivi Construction Oy", country: "Finland", owner: "James Whitfield" },
  "saaristo-foods": { name: "Saaristo Foods Oy", country: "Finland", owner: "Elina Koski" },
  "tammi-industrial": { name: "Tammi Industrial", country: "Finland · Germany", owner: "James Whitfield" },
  "halla-marine": { name: "Halla Marine", country: "Finland", owner: "James Whitfield" },
  "lumi-health": { name: "Lumi Health Oy", country: "Finland", owner: "Elina Koski" },
};

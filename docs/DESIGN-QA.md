# Design QA: final polish pass

Stream: polish. Every route was captured at 393x852 (iPhone 16) and 1440x900 on the demo workspace
(`GTMX_DEMO=1`, auth off), then reviewed against `/mnt/project-files/design/refinement-brief.md`.
Routes covered: `/`, `/welcome`, `/accounts`, an account, its `/brief`, `/import`, `/drafts`, `/drafts/new`,
a draft, `/campaigns`, a campaign audience and run sheet, `/team`, `/pipeline`, `/briefs`, an owner brief,
`/settings`, `/settings/library`, `/settings/drivers`, `/signin`, `/r/<token>`, `/addin/taskpane?mock=`,
the connector consent page, the ⌘K palette open and the Log call sheet open. No horizontal overflow on any
route at either width. Behaviour is unchanged; e2e selectors were not touched.

Before/after pairs (393 phone, dsf 3) are in `/mnt/project-files/swarm/final-polish-<screen>-{before,after}.png`
for `today`, `accounts`, `account`, `campaigns`, `brief`, `palette` (and `settings`).

## Shared system

| Issue | Fix |
|---|---|
| Back links were placed three ways (above the title, under it with `-mt-4`, bare text with no arrow) and only some had a 44px target | `BackLink` and a `back` prop on `Page` (`src/components/shell/page.tsx`): always "← Label" above the title, 44px target, 11px label rhythm kept with negative margins |
| Index line missing on Settings, Campaigns (all three screens) and the owner brief, so the Swiss running line broke on those pages | Settings is `07`; Campaigns are `03` (batch drafting) and now light up the Drafts tab; owner brief is `06 — Briefs · <owner>` |
| Display titles broke on a hyphen or left a single word on the last line | `text-wrap: balance` on h1/h2, `pretty` on paragraphs (globals, polish block) |
| Content could sit under the status bar in the installed PWA (`viewport-fit=cover`) | `#content` and the phone palette take `env(safe-area-inset-top)`; the floating search/avatar sits at `0.25rem + inset` so it stays aligned with the index line |
| Index line printed on briefs | Index line and back links are `print:hidden` |

## Today

| Issue | Fix |
|---|---|
| Demo strip wrapped to two lines on the phone ("Demo workspace · / AI simulated") | One line: "Demo · AI simulated", step count only from `sm` up, right padding matched to the real width of the search/avatar cluster |
| Red on every overdue row in Due back (16 red numerals plus the date, the ink panel and the timeline) | Due back is ink; "days late" is ink, other units muted. Red now: the date numeral, the "Next best move" label, the timeline |
| Inline "What happened on the call?" field collapsed to ~18px on the phone (`flex-1` in a column) | Full width, 44px, Save stays full width under it |

## Accounts

| Issue | Fix |
|---|---|
| Driver strip on the phone had two right columns (count, then Reach) that did not line up | The count joins the date line ("1 Jan 2027 · 14 days · 695 accounts"); the right edge holds only Reach |
| Nearest driver used red twice (bar and date) | Red bar only |

## Account dossier and pre-call brief

| Issue | Fix |
|---|---|
| Each person was a row plus a lone "PRIVACY" row with a double rule | Privacy toggle sits at the end of the person's row (`aria-expanded`, panel below); one row, one rule per person |
| Back links without a target size | `BackLink` |

## Campaigns

| Issue | Fix |
|---|---|
| "Your campaigns" row on the phone squeezed the name to "Germa…" beside the progress line | Stacks on the phone: status, name, bar, progress |
| Label repeated the title ("Running · Germany e-invoicing" over "Germany e-invoicing"); run sheet header the same | Driver name dropped from the label when it equals the campaign name |
| Driver rows cut the date mid-way ("1 JAN 20…") | On the phone the date moves to the count line ("695 accounts · 1 Jan 2027 · in 14 days") |
| Audience page had two ways back (top and a desktop-only "All campaigns") | One back link above the title |

## Briefs

| Issue | Fix |
|---|---|
| Owner brief had no index line; its back link said "Briefs" with no arrow, at a different height from every other screen | Standard index line and `BackLink` |
| Actions wrapped on the phone with "Download .md" indented by its padding | Two equal buttons, the download as a quiet line flush left under them |
| "0 with news, of 0" | "3 of 12 with news", or "None owned" |

## Settings

| Issue | Fix |
|---|---|
| Section links wrapped to four rows on the phone | One swipeable line (no scrollbar), wraps as before from `sm` up |
| Index meta repeated the section list right above the same list | Meta shows the running date like other screens |

## ⌘K palette

| Issue | Fix |
|---|---|
| Phone hid the second line, so five "Kaisa Ahonen" results were indistinguishable | Title and context ("CIO, Aurorahonka Systems Ab") stacked on the phone |
| Full-screen palette started under the status bar in the installed app | Safe-area top padding on the phone |

## Reviewed, no change needed

Welcome, sign-in, request form (letterhead), add-in task pane, connector consent, Team roster, Pipeline,
Drafts studio and letter, Import, Library, Drivers, Log call sheet: grid, type scale, ≤3 reds, one ink panel,
44px targets and empty states were consistent. The full-page screenshot of the accounts ledger shows blank rows
below the fold: that is the virtualised list, not a rendering gap.

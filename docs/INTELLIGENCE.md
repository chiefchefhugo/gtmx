# Intelligence layer

GTMx drafts and classifies with Claude through one boundary, `getAi(db)` in
`src/server/integrations/ai`. It is **off by default**: the offline stub
(rule-based classifier, marked `[STUB DRAFT]` drafts) runs unless you turn the
real provider on. A human sends every message; nothing here sends mail.

Prefer your Claude subscription over an API key? Use the Claude connector instead: your own Claude writes
with GTMx's brief and rules and saves drafts here (`docs/CONNECTOR.md`). The writing rules both paths use live
in `src/server/integrations/ai/writing-rules.ts`.

## Turn it on

```bash
# .env.local
GTMX_AI_MODE=anthropic
ANTHROPIC_API_KEY=...            # Claude Console > API keys
GTMX_AI_MONTHLY_BUDGET_USD=20    # optional; default 20
```

Both `GTMX_AI_MODE=anthropic` and a key are required. With the mode set but no
key, the app logs a warning and stays on the stub. Restart `pnpm dev` after
changing env.

Check it: `GET /api/intelligence/usage` (or `pnpm tsx scripts/intelligence.ts usage`)
returns `mode: "anthropic"` and the month's spend.

## What runs where

| Job | Model | Where | Trigger |
| --- | --- | --- | --- |
| Classify a mail (category, objection, dates, people, summary) | Claude Haiku 5.5 (`claude-haiku-5-5`), effort low | `getAi().classify` | Mail sync (`src/server/mail/ingest.ts`) |
| Draft email / LinkedIn note / call talk track | Claude Opus 5.5 (`claude-opus-5-5`), effort medium | `getAi().draft` | `POST /api/drafts` |
| Style card from your sent mail | Claude Sonnet 5.5 (`claude-sonnet-5-5`), effort low | `src/server/intelligence/style.ts` | `POST /api/intelligence/style` |
| Research brief from stored facts | Claude Opus 5.5, effort low | `src/server/intelligence/research.ts` | `POST /api/intelligence/research` |

In stub mode the style card and research brief use deterministic versions
(lengths, greetings, sign-offs, register, overused phrases; a fact list with a
driver-based pitch angle: subsidiaries in countries where an active business driver applies).

Reliability: structured JSON output (schema from zod, validated again on
return, plus rule checks such as the 300-character LinkedIn limit, fact ids,
clichés and `doNotRepeat` lines). One repair round on invalid output, then an
error. Retries with exponential backoff on 408/409/429/5xx and connection
errors (3 attempts, honours `retry-after`), 60 s timeout per request. A failed
classification falls back to the offline rules so mail sync never stops.
Drafts, style cards and briefs use Anthropic's server-side refusal fallback.

Prompt caching: the system prompts are frozen strings and the style card is a
second cached system block, so repeated drafts pay ~5% for that prefix.
Per-account data goes in the user message after the cache breakpoints.

## Memory and key dates

After each logged mail, `src/server/intelligence/memory.ts` appends one
`account_memory` line (append-only) and, for replies that ask to be contacted
later, writes the earliest mentioned date to `key_dates`. Dates come from the
classifier plus a deterministic extractor (`dates.ts`) that reads English and
Finnish: "January 2027", "tammikuussa 2027", "maaliskuun lopussa", "after the
summer" / "kesän jälkeen" (15 Aug), "Q2" (1 Apr), "7.1.2027", "in two weeks".

## Research sources

- **PRH / YTJ open data** (`avoindata.prh.fi`, Finnish trade register): name,
  company form, registration date, main line of business, city, website.
  Licence CC BY 4.0; every brief that uses it ends with the credit line
  "Registry data: Finnish Patent and Registration Office (PRH), YTJ open data, CC BY 4.0."
- **GLEIF** (`api.gleif.org`, CC0): LEI, ultimate parent, and level 2 direct
  children. Subsidiary countries become `account_locations` suggestions; they
  are added only when you accept (`applyLocations: true`).
- No LinkedIn, no scraping. Facts are stored in `account_facts` with source
  URL, found date and a 180-day expiry; briefs in `research_briefs` (stale
  after 30 days) with citations.

## Data sent to Anthropic

Only in anthropic mode, only through `getAi`, and every call is logged in
`ai_audit_log` with a SHA-256 of the input, sizes, model, token counts and a
cost estimate. Content is never stored in the log.

| Call | Sent |
| --- | --- |
| Classify | Subject, the new part of the mail body (quoted history removed), the last two one-line summaries for the account |
| Draft | Contact name and title, account name/industry/country, stored facts, account memory lines (these include names, and an email address when no name is known), lines already used, products, meeting slots, your steer, the research brief, your style card |
| Style card | Up to 25 of your recent sent emails (subject and body) and their statistics |
| Research brief | Account name and country, stored facts with source URLs, products |

Registry lookups (PRH, GLEIF) go to those public APIs directly and send only
the Business ID or LEI. Anthropic's commercial API terms apply; API data is
not used for training by default. Check your organisation's retention
settings in the Claude Console.

## Cost guard

`GTMX_AI_MONTHLY_BUDGET_USD` (default 20) caps month-to-date spend (UTC
calendar month, estimated from token counts at list prices):

- At 100%: non-essential calls stop (style card refresh, research briefs,
  drafts marked `essential: false`). Callers fall back to the deterministic versions.
- At 150%: every model call stops. Classification uses the offline rules;
  drafts return a budget error.

`getAiUsage(db)` returns `{ month, spendUsd, calls, inputTokens, outputTokens,
budgetUsd, remainingUsd, overBudget, hardStop }` for a Settings page
(`GET /api/intelligence/usage`).

## Expected monthly cost

Estimate at list prices for one active seller:

| Job | Volume / month | Per call | Month |
| --- | --- | --- | --- |
| Classify (Haiku 5.5) | 600 mails | ~$0.0003 | ~$0.20 |
| Draft (Opus 5.5) | 200 drafts | ~$0.04 (3k in, mostly cached prefix; ~1.5k out incl. thinking) | ~$8 |
| Style card (Sonnet 5.5) | 4 refreshes | ~$0.03 | ~$0.10 |
| Research brief (Opus 5.5) | 50 accounts | ~$0.025 | ~$1.20 |
| **Total** | | | **~$10** |

Drafts dominate. Repairs (rare) double a call's cost. The audit log holds the
real numbers once it runs.

## Wiring for the drafts route

There is one input path: `assembleDraftInput(db, { contactId, channel, ... })`
in `src/server/drafting/assemble.ts` (used by `generateDraft`, so by
`POST /api/drafts`). It gathers facts (plus facts from the business drivers that apply), memory, past
interactions, the learned style card (rules as fallback), lines and angles
already used (from `message_fingerprints` and sent drafts), the latest fresh
research brief, the Finnish register (formal unless the contact writes with
sinä), ranked products with proof points, and the sender from the Settings
profile (`src/server/drafting/sender.ts`).

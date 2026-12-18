# Data model

Source of truth: `src/server/db/schema.ts`. Migrations: `drizzle/` (`pnpm db:generate` after schema edits).

| Table | Purpose | Key points |
| --- | --- | --- |
| `teammates` | Team and account owners; `is_me` marks the user | `request_link_token` powers the no-login request form |
| `accounts` | Companies | `domains[]` (first = primary) match email; `name_key` for fuzzy dedupe; `business_id` (Y-tunnus), `lei`, `parent_lei` for company groups; `mandate_score` (legacy name: driver exposure), `fit_score`; `extra` keeps unmapped import columns |
| `account_locations` | HQ, subsidiaries, branches by country | Matches country-scoped business drivers; drives campaigns and suggestions |
| `contacts` | People | Unique email; `status` active/left/bounced; `do_not_contact` blocks drafts; `last_verified_at` |
| `interactions` | Every email, call, LinkedIn touch, meeting, note | `source_message_id` (Graph internetMessageId) makes sync idempotent; classifier fields; `needs_review` = Review tray |
| `interaction_contacts` | Who was on each interaction | role from/to/cc/attendee |
| `key_dates` | "Come back in January 2027" | Created from replies; shown on Today two weeks ahead |
| `account_facts` | Fact store: every claim a draft may cite | source + URL/interaction + `expires_at` |
| `account_memory` | Append-only running record per account | Never rewritten |
| `message_fingerprints` | Opener, angle, proof point, CTA, phrases of sent mail | Anti-repetition |
| `research_briefs` | Cited briefs | `stale_after` |
| `products` | Product library | triggers, proof points, objections; `driver_ids[]` = business drivers it answers |
| `drivers` | Business drivers: dated or ongoing events that make an account more likely to buy | `category` (regulation, funding, leadership_change, expansion, tech_change, event, seasonal, other) + free `category_label`; scope `countries[]`, `industries[]`, `size_bands[]` (empty = any); `date` null = ongoing; `phase`, `source_url`, `last_checked`, `confidence` confirmed/to_confirm; `preset_key` for installed presets; `active`. The only generic dates a draft may cite |
| `triggers` | Account-specific events: news, job change, funding | `account_id` (null = country-wide, matched via `account_locations`). Type `mandate` is legacy: old rows stay valid but nothing reads them; country deadlines live in `drivers` |
| `campaigns` | Focused list + angle (not a sequencer) | |
| `drafts` | Generated drafts and what the user actually sent | Edits feed the voice profile; `quality` = latest gate result, `ready_at` = approved by the user |
| `draft_versions` | Every generated version, plus hand edits saved before a regenerate | Regenerate never loses text |
| `tasks` | Follow-ups, calls, research, team requests | `source` app/voice/request_link/auto |
| `opportunities` | Five-stage pipeline | booked, held, opportunity, proposal, won/lost (+ reason) |
| `voice_profiles` | Readable, editable style card | default language and follow-up days |
| `import_jobs` | Import history | counts and first 500 errors |
| `ai_audit_log` | Every model call | hash + sizes only |
| `sync_state` | Integration cursors | Graph delta links |

<!-- drivers -->
## Business drivers

`getAccountDrivers(db, accountId)` (`src/server/drivers/account.ts`) is the one reading path for "why now": active drivers whose scope matches the account (countries against HQ and every location, industry as a case-insensitive substring, size band exactly; `src/server/drivers/scope.ts` in SQL, `driverApplies()` in TypeScript, tested to agree) plus the account's triggers, each with days to the date and a one-line `whyNow` ("Poland KSeF in 14 days · 2 entities"). Scoring (`driverMatches`), drafting, the compose context, the pre-call brief, product fit and the account dossier all read from it.

Presets live in `src/server/drivers/presets/` (registry in `index.ts`). "EU e-invoicing mandates" (`eu-einvoicing`) is the one preset today: one driver per country phase, named "<Country> <system>" (e.g. "Poland KSeF"). It is installed on first run (`ensureDefaultDrivers`, flag `drivers.bootstrapped` in `app_settings`, so removing it sticks) and by the seed. Install is idempotent (same name, date and phase are kept as edited).
<!-- end drivers -->

<!-- stream: inbound -->
## Inbound safety and No reply

- `interactions.inbound_security` (jsonb): what the inbound sanitiser (`src/server/security/inbound.ts`) stripped (`removedChars`, `counts`, `flags`), whether the mail looks like prompt injection (`suspicious`, `reasons`), a short `removedSample` of the hidden text (never sent to a model) and `proposals` (changes the mail asked for, each `pending`/`accepted`/`rejected`). `interactions.review_reason` says why a row waits in the Review tray.
- `accounts.no_reply_days`: per-account "No reply" gap in business days (null = `app_settings` key `followups.noReplyDays`, default 5).
- `followup_reminders`: per thread (`thread_key` = Graph conversationId, or `c:<contactId>`), `snoozed_until` and `stopped_at`. No reply items themselves are computed from interactions (`src/server/followups/noreply.ts`), so a reply clears them without bookkeeping. Auto follow-up tasks that mail sync creates for a sent email are no longer listed in Due back; No reply replaces them.
<!-- end stream: inbound -->

<!-- mcp stream -->
## Claude connector
- `mcp_clients`: OAuth clients (DCR registrations and cached Client ID Metadata Documents) with their redirect URIs.
- `mcp_grants`: one row per approved connection (client, scopes, resource, last use, revoked). Revoking revokes all its tokens.
- `mcp_auth_codes`, `mcp_tokens`: SHA-256 hashes only; codes single-use, refresh tokens rotated (`used_at`).
- `mcp_audit`: event, tool, ids, outcome; never content.
- `drafts.source`: `app` or `connector` (saved by the user's own Claude). Settings flag `app_settings.mcp_connector_enabled`.
<!-- end mcp stream -->

# Data model

Source of truth: `src/server/db/schema.ts`. Migrations: `drizzle/` (`pnpm db:generate` after schema edits).

| Table | Purpose | Key points |
| --- | --- | --- |
| `teammates` | Team and account owners; `is_me` marks the user | `request_link_token` powers the no-login request form |
| `accounts` | Companies | `domains[]` (first = primary) match email; `name_key` for fuzzy dedupe; `business_id` (Y-tunnus), `lei`, `parent_lei` for company groups; `mandate_score`, `fit_score`; `extra` keeps unmapped import columns |
| `account_locations` | HQ, subsidiaries, branches by country | Drives mandate campaigns and suggestions |
| `contacts` | People | Unique email; `status` active/left/bounced; `do_not_contact` blocks drafts; `last_verified_at` |
| `interactions` | Every email, call, LinkedIn touch, meeting, note | `source_message_id` (Graph internetMessageId) makes sync idempotent; classifier fields; `needs_review` = Review tray |
| `interaction_contacts` | Who was on each interaction | role from/to/cc/attendee |
| `key_dates` | "Come back in January 2027" | Created from replies; shown on Today two weeks ahead |
| `account_facts` | Fact store: every claim a draft may cite | source + URL/interaction + `expires_at` |
| `account_memory` | Append-only running record per account | Never rewritten |
| `message_fingerprints` | Opener, angle, proof point, CTA, phrases of sent mail | Anti-repetition |
| `research_briefs` | Cited briefs | `stale_after` |
| `products` | Product library | triggers, proof points, objections |
| `triggers` | Mandates and other events by country/date | Mandate dates come only from here |
| `campaigns` | Focused list + angle (not a sequencer) | |
| `drafts` | Generated drafts and what the user actually sent | Edits feed the voice profile; `quality` = latest gate result, `ready_at` = approved by the user |
| `draft_versions` | Every generated version, plus hand edits saved before a regenerate | Regenerate never loses text |
| `tasks` | Follow-ups, calls, research, team requests | `source` app/voice/request_link/auto |
| `opportunities` | Five-stage pipeline | booked, held, opportunity, proposal, won/lost (+ reason) |
| `voice_profiles` | Readable, editable style card | default language and follow-up days |
| `import_jobs` | Import history | counts and first 500 errors |
| `ai_audit_log` | Every model call | hash + sizes only |
| `sync_state` | Integration cursors | Graph delta links |

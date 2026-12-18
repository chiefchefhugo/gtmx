# API

JSON over HTTP, Next.js route handlers in `src/app/api`. Errors: `{ error, details? }` with a 4xx/5xx status. Dates are ISO strings.
Server components can skip HTTP and call `src/server/queries/*` with `await getDb()`.

| Method | Path | What |
| --- | --- | --- |
| GET | `/api/health` | DB kind (and the account count while sign-in is off) |
| GET | `/api/dashboard` | Today: keyDates, due (with `overdue`), teamRequests by teammate, suggested (with `signal`), meetings, pipeline counts |
| GET | `/api/accounts?q&country&driverId&ownerId&status&starred&sort=name\|recent\|driver&cursor&limit` | Keyset-paged list `{ items, nextCursor }` |
| POST | `/api/accounts` | Create (409 if the domain exists) |
| GET/PATCH | `/api/accounts/:id` | Detail with owner, locations, contacts, key dates, open tasks, opportunities, latest brief |
| GET | `/api/accounts/:id/timeline?before` | Interactions newest first, with contacts |
| POST | `/api/accounts/:id/notes` | Log a call, LinkedIn touch, meeting or note by hand |
| GET/POST | `/api/contacts`, PATCH `/api/contacts/:id` | People |
| GET | `/api/search?q` | Accounts, people, messages |
| GET/POST | `/api/tasks`, PATCH `/api/tasks/:id` | Done / snooze / reopen rules |
| GET | `/api/pipeline` | Opportunities grouped by stage |
| POST | `/api/opportunities`, PATCH `/api/opportunities/:id` | Won/lost needs a one-line reason |
| GET | `/api/key-dates`, PATCH `/api/key-dates/:id` | |
| GET/POST | `/api/team`, PATCH `/api/team/:id`, POST `/api/team/:id/rotate-link` | Teammates and request links |
| GET/POST | `/api/requests/:token` | Public no-login request form (returns only the teammate's name) |
| POST | `/api/import/preview` | multipart `file` (+`kind`) → headers, sample, suggested mapping |
| POST | `/api/import/commit` | multipart `file`, `kind`, `mapping` JSON → counts and row errors |
| GET | `/api/import/commit` | Import history |
| POST | `/api/mail/sync` | One mail sync (stub mailbox in dev) |
| GET/POST | `/api/review` | Review tray: list, link to account, dismiss |
| POST | `/api/slots` | `{ emails, from?, days, durationMin, timeZone, language }` → free slots with labels |
| GET | `/api/directory?q` | Company directory search (stub) |
| POST | `/api/drafts` | `{ contactId \| draftId, channel?, language?, angle?, steer?, slots? }` → `{ draft, version, versions, quality, noteForSeller }` (draftId = regenerate as a new version) or 422 needs_research |
| GET | `/api/drafts` | Drafts studio: `{ needsReview, ready, sent }` (sent = last 7 days) |
| GET/PATCH | `/api/drafts/:id` | Draft + versions; PATCH `{ subject?, text?, channel?, language?, angle?, ready?, status: "discarded"?, restoreVersionId? }` re-runs the quality gate on text edits |
| POST | `/api/drafts/:id/sent` | `{ subject?, text?, followUp?: { date, reason? } }` → logs outbound interaction + fingerprint + account memory, optional key date. The human sends; GTMx only records |

<!-- accounts stream -->
| Method | Path | What |
| --- | --- | --- |
| PATCH | `/api/accounts/bulk` | `{ ids (1-500 uuid), patch: { starred?, ownerId?, status? } }` → `{ updated }` |
| GET/POST | `/api/drivers` | GET `{ items, presets, strip }` (every business driver, preset status, the Accounts strip: accounts per driver by next date). POST creates a driver |
| GET/PUT/DELETE | `/api/drivers/:id` | One driver; DELETE also unlinks it from products |
| GET/POST | `/api/drivers/presets` | POST `{ key, action: "install" \| "remove" }`; install is idempotent |
| POST | `/api/drivers/import` | `{ text, commit }`: CSV or pasted spreadsheet rows → preview `{ drivers, errors }`, then `saved: { created, updated }` (same name and date updates) |
| POST | `/api/drafts` | `{ contactId, channel, language?, steer?, slots? }` → grounded draft (stub AI) or 422 needs_research |
<!-- stream: ai (intelligence) -->
| GET | `/api/intelligence/usage` | `{ mode, month, spendUsd, calls, inputTokens, outputTokens, budgetUsd, remainingUsd, overBudget, hardStop }` |
| POST | `/api/intelligence/style` | Rebuild the style card from sent mail → `{ card, stats, source, sampleSize, stored }` |
| POST | `/api/intelligence/research` | `{ accountId, applyLocations? }` → 201 brief + facts added + GLEIF location suggestions, or 422 needs_research |
<!-- end stream: ai -->


<!-- m365 stream: access gate, Microsoft 365, settings -->
### Access, Microsoft 365 and settings

All routes below except sign-in/setup/microsoft/callback need a session when the gate is on (`GTMX_AUTH`, default on in production). Unauthenticated API calls get `401`; cross-origin writes get `403`.

| Method | Path | What |
| --- | --- | --- |
| POST | `/api/auth/setup` | First run: `{ passphrase }` (min 12 chars) → sets it and signs in. 409 once set |
| POST | `/api/auth/signin` | `{ passphrase }` → session cookie. Rate limited (429 + Retry-After) |
| POST | `/api/auth/signout`, `/api/auth/signout-all` | This device / every device |
| POST | `/api/auth/passphrase` | `{ current, next }` → change, signs out other devices |
| GET | `/api/auth/microsoft` | Sign in with the linked Microsoft account (graph mode) |
| GET | `/api/m365/connect` → `/api/m365/callback` | OAuth auth code + PKCE; tokens stored encrypted |
| POST | `/api/m365/disconnect` | Delete Microsoft tokens |
| GET | `/api/m365/status` | Mode, connected account, last sync, scopes |
| GET/PUT | `/api/settings/profile` | `{ name, emailSignature, defaultLanguage: en\|fi, timeZone }` |
| GET | `/api/settings/export` | All data as a JSON download (no secrets) |
| POST | `/api/settings/delete` | `{ confirm: "DELETE MY DATA" }` → erase everything but the passphrase |

<!-- people stream: next best contact -->
| Method | Path | What |
| --- | --- | --- |
| GET | `/api/suggestions?limit=` | Ranked next moves `{ items: [{ contactId, accountId, score, signal, reason, channel, angle, components[] }] }`; one person per account; excludes unsubscribed, bounced, left, held and anyone written to inside the gap |
| POST | `/api/suggestions/feedback` | `{ contactId, kind: "not_relevant" \| "snooze" }`. Snooze holds 7 days; not relevant holds 90 days and down-weights similar function, seniority, country and trigger for 90 days. Stored in `app_settings` (`suggestion_feedback`). Scoring prefs: `suggestion_prefs.minGapBusinessDays` (default 5); weekly touch goal: `weekly_touch_goal` (default 25) |
<!-- end people stream -->
<!-- stream: calls -->
| Method | Path | What |
| --- | --- | --- |
| POST | `/api/calls/parse` | `{ transcript }` → proposed `{ outcome, summary, nextStep, keyDate, meeting, stage }`. Saves nothing |
| POST | `/api/calls` | Reviewed call note → interaction (call), memory, key date, follow-up task, opportunity (meeting booked = stage booked, stage only moves forward) |
| POST | `/api/calls/sync` | `{ daysBack?, daysAhead? }` calendar → opportunities at booked/held, idempotent by event id → counts |
| PATCH | `/api/opportunities/:id` | now also accepts `reason` (one line) stored in `opportunity_stage_history` |

Pages: `/accounts/:id/brief` is the one-screen pre-call brief. `opportunity_stage_history` (from, to, at, reason) is written on every stage change; `getAccountStageHistory` / `getOpportunityHistory` in `src/server/queries/stageHistory.ts`.
<!-- end stream: calls -->

<!-- stream: inbound -->
| Method | Path | What |
| --- | --- | --- |
| GET | `/api/review` | Review tray rows, now with `reviewReason`, `inboundSecurity` (stripped counts, flags, `suspicious`, `reasons`, pending `proposals`) and `accountName` |
| POST | `/api/review` | `{ interactionId, accountId?, accept?: field[], dismiss? }`: link and confirm proposals (`memory`, `key_date`, `follow_up`, `do_not_contact`, `contact_email`, `contact_phone`); every other pending proposal is rejected. `payment`/`owner`/`stage` are never applied from mail |
| GET/PUT | `/api/settings/followups` | `{ noReplyDays }` (1-30 business days, default 5) |
| PATCH | `/api/accounts/:id` | also accepts `noReplyDays` (null = global default) |
| POST | `/api/drafts` | also accepts `replyTo` (interaction id of the unanswered email): follow-up angle with that email as context |

Pages: Today shows "No reply" (Write follow-up → `/drafts/new?contactId=…&angle=follow_up&replyTo=…`, drafted only on open; Snooze 3 days; Stop reminding) and "Review" (held mail with its reason). The account timeline marks "Hidden text removed" and "In review".
<!-- end stream: inbound -->
## Outlook add-in (outlook stream)
- `GET /api/addin/lookup?email=…&others=a@x,b@y` — add-in bearer token (or session). Returns `{known:false, addUrl, alsoOn}` or the dossier (`account`, `contact`, `driver`, `touches`, `tasks`, `keyDates`, `links`). Matches the contact email first, then the account domain (free-mail domains never match by domain).
- `POST /api/addin/pair` `{code,label?}` — public, one-time code, 8 tries per 10 minutes per client. Returns `{token}` once.
- `POST /api/settings/addin/pairing` (session) new code; `GET /api/settings/addin/devices`; `DELETE /api/settings/addin/devices/:id` revoke.

<!-- mcp stream -->
## Claude connector (mcp stream)
- `POST /api/mcp` — remote MCP server (Streamable HTTP, stateless). `Authorization: Bearer <access token>` only. Tools: `find_people`, `next_moves`, `get_writing_brief`, `check_draft`, `save_draft`, `log_touch` (scope `gtmx:log`); prompt `write_outreach`. No token: 401 with `WWW-Authenticate: Bearer resource_metadata=…, scope=…`; missing scope: 403 `insufficient_scope`; connector off: 403.
- `GET /.well-known/oauth-protected-resource[/api/mcp]` (RFC 9728), `GET /.well-known/oauth-authorization-server` (RFC 8414).
- `POST /api/oauth/register` (RFC 7591, JSON; public clients; redirect URIs from the allow-list), `POST /api/oauth/token` (form: `authorization_code` + PKCE, `refresh_token`), `POST /api/oauth/revoke` (RFC 7009).
- `GET /oauth/authorize` — consent page (session). `POST /api/oauth/authorize` — its form (session + same-origin), 303 to the client with `code`, `state`, `iss`.
- `GET /api/settings/connector` → `{enabled, clients}`; `PATCH` `{enabled, revokeAll?}`; `DELETE /api/settings/connector/clients/:id` (session).
<!-- end mcp stream -->

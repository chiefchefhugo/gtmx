# Decisions

Changes to the stack in the build brief are recorded here with the reason.

## 2026-12-18: Drizzle ORM + embedded PGlite for local development
- **What:** Postgres schema in Drizzle (`src/server/db/schema.ts`), SQL migrations in `drizzle/`. Locally the app runs on PGlite (Postgres compiled to WASM, stored in `.data/pglite`). Setting `DATABASE_URL` switches to postgres-js against Supabase or any Postgres with the same migrations.
- **Why:** no accounts, money or secrets are needed to develop and test (hard rule until Hugo approves), tests run against real Postgres semantics in memory, and the move to Supabase is a connection string.
- **Trade-off:** PGlite allows one process per data directory. Stop `pnpm dev` before `pnpm db:seed`.

## 2026-12-18: Single-user data model, no workspace column yet
- GTMx is Hugo's personal tool first. Tables have no `workspace_id`. Phase 3 (boutique firms) adds it with Supabase row-level security; every query already goes through `src/server/queries/*`, so the change is contained.

## 2026-12-18: Embeddings deferred
- The intelligence spec uses pgvector for recall and the similarity gate, with the embedding model chosen at build. No vector column yet; it will be added in a migration with the model, so we don't fix a dimension prematurely. PGlite and Supabase both support pgvector.

## 2026-12-18: Integrations behind interfaces, stubbed
- `src/server/integrations/m365` (Graph shapes: delta mail, getSchedule, directory) and `src/server/integrations/ai` (classify, draft, shaped after the intelligence spec) each have a `stub` implementation selected by `GTMX_M365_MODE` / `GTMX_AI_MODE`. The stub never touches a real mailbox or model. Stub drafts are marked `[STUB DRAFT]`.
- Every AI call passes through `getAi(db)`, which writes `ai_audit_log` (hash and sizes only, never content). This is the hard rule's audit log.

## 2026-12-18: Import is stateless preview + commit
- `POST /api/import/preview` parses and suggests a column mapping; `POST /api/import/commit` receives the same file plus the confirmed mapping. No uploads are stored on the server.
- Re-imports fill blanks and never overwrite what the user edited. Unmapped columns are kept in `extra` so nothing curated is lost.

## 2026-12-18: Rule-based suggestions and classification for now
- Dashboard "suggested contacts" ranks accounts with an upcoming business driver (originally: mandate) in a country where they operate and no touch in 60 days. The stub classifier is keyword-based (EN/FI). Both keep their output shapes when the intelligence layer replaces them.

<!-- stream: ai (intelligence) -->
## 2026-12-18: Anthropic provider behind GTMX_AI_MODE, stub stays default
- **What:** `AnthropicProvider` (`src/server/integrations/ai/anthropic.ts`) implements `AiProvider` with the official `@anthropic-ai/sdk` (added as a dependency: typed errors, structured-output helpers and the beta surface for refusal fallbacks are not worth reimplementing over `fetch`). Haiku 5.5 classifies, Opus 5.5 drafts and writes research briefs, Sonnet 5.5 learns the style card. It turns on only with `GTMX_AI_MODE=anthropic` and `ANTHROPIC_API_KEY`; see `docs/INTELLIGENCE.md`.
- **Output contract:** structured JSON (zod schema -> JSON schema), validated again on return plus rule checks; one repair round, then an error. Retries/backoff live in the provider (SDK retries off) so the policy is in one tested place.
- **Audit:** `ai_audit_log` gains token counts, a cost estimate and a status (`ok`, `error`, `refused_budget`, `fallback_stub`). Still hash and sizes only, never content. `voice_profiles` gains `style_card`, `style_stats`, `style_card_updated_at`.
- **Budget:** `GTMX_AI_MONTHLY_BUDGET_USD` (default $20). Non-essential calls stop at 100%, everything at 150%; classification then falls back to the offline rules so mail sync never breaks.
- **Memory:** `ingest.ts` now calls `updateAccountMemory` (append-only memory line + key dates from the classifier and a deterministic EN/FI date extractor). Key dates are recorded for not-now, out-of-office and other replies that name a future date, not only not-now/OOO.
- **Research:** PRH/YTJ open data (CC BY 4.0, credited in each brief) and GLEIF level 2 (CC0). Subsidiary countries are suggestions until accepted. No LinkedIn.
<!-- end stream: ai -->

<!-- m365 stream -->
## 2026-12-18: Single-owner access gate in the Next 16 proxy
- **What:** `src/proxy.ts` (Next 16's renamed middleware, Node runtime) runs `src/server/auth/gate.ts`: CSRF origin check on API writes, public allow-list (`src/server/auth/routes.ts`), then a signed cookie checked against the `auth_sessions` table. On by default in production builds, off in dev/tests (`GTMX_AUTH`). Route handlers that change security state re-check the session.
- **Why:** one owner, no identity provider needed until IT approves; server-side rows make "sign out everywhere" real. The proxy shares the process (and the PGlite handle) with route handlers.

## 2026-12-18: Microsoft Graph via fetch, not @azure/msal-node
- **What:** OAuth auth code + PKCE and four Graph calls hand-rolled on `fetch` (`src/server/integrations/m365/{oauth,graph,tokens}.ts`).
- **Why:** we need three token calls and four endpoints; MSAL would add a large dependency and its own token cache, while we want tokens AES-256-GCM encrypted in our database. Plain fetch is fully mockable in tests (paging, 410 resync, Retry-After).

<!-- drivers -->
## 2026-12-18: Business drivers generalise mandates (Hugo's request)
- **What:** e-invoicing mandates are no longer a special concept. A `drivers` table holds user-defined business drivers (regulation, funding, leadership change, expansion, technology change, event, seasonal, other, plus a free label), each with a scope (countries, industries, size bands; empty = any) and a date or "ongoing". Account-specific events stay in `triggers` (now with `account_id`). One reader, `getAccountDrivers`, feeds scoring ("driver urgency"), drafts (angle `driver`, "Why now / key event"), the compose and pre-call "Why now", product fit ("drivers it answers") and the Accounts strip ("What's driving decisions", `?driver=<id>`; `?country` still works). Settings → Business drivers edits them, imports CSV/pasted rows and installs presets.
- **Why:** Hugo: the mandates are an example of what he sells and what drives his buyers, not the product. GTMx will be sold to boutique sales firms selling anything, so the core concept has to be generic. Hugo's EU e-invoicing mandate table survives as the first preset, installed on first run.
- **Kept for compatibility:** trigger type `mandate` (old rows stay valid, nothing reads them), column `accounts.mandate_score` (driver exposure), `?sort=mandate`, angle id `mandate` on old drafts (labelled as the driver angle). `/api/mandates` was removed (nothing used it); use `/api/drivers`.
<!-- end drivers -->

<!-- stream: inbound -->
## 2026-12-18: Inbound mail is sanitised before any AI reads it (critic S-1)
- **What:** `src/server/security/inbound.ts` turns every inbound email into visible text (htmlparser2, added as a dependency: a small, widely used streaming HTML parser; regex-only stripping breaks on nesting and unclosed tags). Hidden elements (inline style, simple `<style>` class rules, `hidden`, `aria-hidden`), comments, scripts, zero-width/tag/bidi characters and long base64/hex runs are removed and recorded on the interaction. Graph mail is now fetched as HTML, because Graph's own text conversion keeps text hidden by styling.
- **Injection:** EN + FI phrase rules (instructions to an AI, system prompt, forward this, bank/IBAN changes) mark mail `suspicious`: it goes to the Review tray, is classified by the offline rules (the model never sees it), adds no memory line or key date and is left out of draft context until reviewed. All untrusted text reaches the model between `<<<UNTRUSTED_DATA>>>` delimiters and every system prompt says it is data.
- **Guard:** `guardInboundChanges` — contact email/phone, payment details, owner and stage are never changed from mail without a confirm in the Review tray (today mail never changed owner or stage; contact detail requests are now detected and proposed). Memory, key dates and follow-ups from clean mail still apply at once.

## 2026-12-18: No reply reminders, drafted on open (critic S-2)
- Computed, not stored: the latest outbound email per thread with no non-OOO reply after N London business days (weekends skipped; UK bank holidays not yet). Exclusions: do-not-contact, bounced/left, last reply not-now/unsubscribe, an open future key date for the person, a newer email to them, won/lost or paused/customer accounts. Snooze/stop per thread in `followup_reminders`.
- The follow-up draft is generated only when "Write follow-up" opens the Letter (no AI spend on ignored reminders). The draft input carries `replyTo` (subject, body, opening); the prompt asks for 40-90 words, one new point (driver update or proof point), and the opening gate forbids reusing the original opening. "No reply" also adds up to 8 points to the next-best-move score.
<!-- end stream: inbound -->
<!-- outlook stream -->
## 2026-12-18: Outlook add-in uses the XML add-in-only manifest, Mailbox 1.5
- **What:** `outlook-addin/manifest.template.xml` (XML, `VersionOverrides` 1.1 with `DesktopFormFactor` and `MobileFormFactor`), `Mailbox` requirement set 1.5, permission `ReadItem`. A script fills in the host (`scripts/addin-manifest.mjs`).
- **Why:** checked Microsoft Learn (Dec 2026): the unified JSON manifest is the long-term direction and works for Windows, Mac and web, but Microsoft's own mobile page still says add-ins using the unified manifest are not supported in Outlook on mobile; Outlook on iOS needs the XML manifest's `MobileFormFactor` (`MobileMessageReadCommandSurface` + `MobileButton`). Hugo wants iPhone, so XML is the only single manifest that covers every client. Mailbox 1.5 is the highest set Outlook mobile supports; `item.from`, `to` and `cc` (read mode) are 1.1 and the `ItemChanged` handler is 1.5. Revisit when Microsoft lists mobile as supported for the unified manifest.
- **Pane:** `/addin/taskpane` loads office.js from `https://appsforoffice.microsoft.com` only. CSP lives in `src/server/security/csp.ts`: `frame-ancestors 'none'` and `X-Frame-Options: DENY` everywhere except `/addin/*`, which allows only Outlook web hosts to frame it (desktop and mobile embed it in a native webview).
- **Auth:** the GTMx session cookie is unavailable in Outlook's third-party webview, so Settings issues a one-time pairing code (10 min) that the pane trades for a long-lived read-only bearer token (`addin:read`, 180 days, SHA-256 hashed, revocable; tables `addin_pairings`, `addin_tokens`). `/api/addin/*` accepts only that token or the owner session, is rate limited, and CORS is limited to GTMx's own origin. The token can do exactly one thing: look an email address up.
<!-- end outlook stream -->
<!-- deploy stream -->
## 2026-12-18: Hosted trial on Vercel Hobby + Neon (Marketplace)
- **What:** import the GitHub repo in Vercel, add Neon from the project's Storage tab (it sets `DATABASE_URL` pooled and `DATABASE_URL_UNPOOLED` direct), redeploy. `vercel.json` runs `pnpm run vercel-build` (migrate under an advisory lock over the unpooled URL, owner passphrase from env, one-time demo seed, then `next build`). Functions in `lhr1`. Steps for Hugo: `docs/DEPLOY.md`.
- **Why import over the Deploy button:** the button (`/new/clone?...&products=[neon]`) provisions Neon in one flow but clones the code into a second GitHub repo that never receives updates from this one. Import keeps auto-deploys on every merge to `main`. The button stays in the README as the quick alternative.
- **Security:** hosted mode (`VERCEL=1`) has no first-run setup screen (no first-visitor takeover); the passphrase comes from `GTMX_OWNER_PASSPHRASE` once and is stored as a scrypt hash. One `GTMX_SECRET` (20+ characters, from a password manager) is stretched with HKDF into the master key, so Hugo never has to produce 64 hex characters on an iPhone. noindex via robots.txt, meta and `X-Robots-Tag`. Previews never migrate or seed the shared database.
<!-- end deploy stream -->

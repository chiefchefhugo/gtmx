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
- Dashboard "suggested contacts" ranks accounts with an upcoming mandate in a country where they operate and no touch in 60 days. The stub classifier is keyword-based (EN/FI). Both keep their output shapes when the intelligence layer replaces them.

<!-- m365 stream -->
## 2026-12-18: Single-owner access gate in the Next 16 proxy
- **What:** `src/proxy.ts` (Next 16's renamed middleware, Node runtime) runs `src/server/auth/gate.ts`: CSRF origin check on API writes, public allow-list (`src/server/auth/routes.ts`), then a signed cookie checked against the `auth_sessions` table. On by default in production builds, off in dev/tests (`GTMX_AUTH`). Route handlers that change security state re-check the session.
- **Why:** one owner, no identity provider needed until IT approves; server-side rows make "sign out everywhere" real. The proxy shares the process (and the PGlite handle) with route handlers.

## 2026-12-18: Microsoft Graph via fetch, not @azure/msal-node
- **What:** OAuth auth code + PKCE and four Graph calls hand-rolled on `fetch` (`src/server/integrations/m365/{oauth,graph,tokens}.ts`).
- **Why:** we need three token calls and four endpoints; MSAL would add a large dependency and its own token cache, while we want tokens AES-256-GCM encrypted in our database. Plain fetch is fully mockable in tests (paging, 410 resync, Retry-After).

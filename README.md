# GTMx

A premium outreach workspace for sellers who value every client conversation. Personal tool first (Hugo is test user one).

Every account gets a "why now" from **business drivers**: dated or ongoing events that make it more likely to buy
(a regulation deadline, a funding round, a leadership change, a trade fair, budget season), scoped by country,
industry and size. Add your own in Settings → Business drivers, import them from a spreadsheet, or install a preset.
"EU e-invoicing mandates" is the first preset and is installed on first run.

## Run locally

```bash
pnpm install
pnpm db:seed        # 3,000 fake Finnish accounts + the EU e-invoicing drivers preset into the embedded PGlite DB (.data/pglite)
pnpm dev            # http://localhost:3000
pnpm test
```

No accounts or secrets are needed: the database is embedded PGlite, and Microsoft 365 and AI are stubbed
(`GTMX_M365_MODE=stub`, `GTMX_AI_MODE=stub`). Set `DATABASE_URL` to use a real Postgres/Supabase instance.
Stop `pnpm dev` before running `pnpm db:seed` (PGlite allows one process per data directory).

## Access and security (m365 stream)

- **Sign-in gate.** Production builds (`pnpm build && pnpm start:local`) require sign-in: on first run you choose a
  passphrase at `/signin`; sessions last 30 days from last use. `pnpm dev` and `pnpm test` run with the gate off.
  Force it either way with `GTMX_AUTH=on|off`. Public without sign-in: `/api/health`, `/signin`, the teammate
  request form `/r/[token]` and `/api/requests/[token]`, static assets.
- **Run on a work computer** with `pnpm start:local` (listens on 127.0.0.1 only).
- **Microsoft 365** stays off (`GTMX_M365_MODE=stub`) until IT registers the app. Then set `GTMX_M365_MODE=graph`,
  `GTMX_M365_TENANT_ID`, `GTMX_M365_CLIENT_ID` (and optionally `GTMX_M365_CLIENT_SECRET`) and connect in Settings.
  GTMx only reads; nothing is ever sent.
- Tokens are encrypted with `GTMX_ENCRYPTION_KEY` or a generated `.data/gtmx.key`. Back up `.data/` as a whole.
- Settings (`/settings`, avatar menu): profile, Microsoft 365, AI, data export / erase, passphrase, sign out everywhere.
- For IT: [`docs/SECURITY.md`](docs/SECURITY.md) (threat model, Azure app registration, data flows).

## Layout

| Path | Owner | What |
| --- | --- | --- |
| `src/app/(app)/**`, `src/components/**`, `src/styles/**`, `public/`, `src/lib/mock/**` | front end | Pages, design system, PWA |
| `src/app/api/**`, `src/server/**`, `drizzle/**`, `scripts/**` | back end | API, DB schema, import, integrations |
| `src/lib/types.ts` | shared | Domain types (client-safe) |

Sample import files with invented data: `samples/accounts.xlsx`, `samples/accounts.csv`, `samples/contacts.csv` (`npx tsx scripts/make-samples.ts 300` regenerates them).

See `docs/DATA_MODEL.md`, `docs/API.md` and `docs/DECISIONS.md`.

## Quality (quality stream)

`pnpm e2e` builds and runs the Playwright smoke, accessibility (axe, WCAG 2.1 AA) and PWA suite at
1440 and 390 px against an invented database; `pnpm perf` measures load and interaction timings.
GTMx installs as a phone app (manifest, icons, offline Today). Numbers and details: [`docs/QUALITY.md`](docs/QUALITY.md).

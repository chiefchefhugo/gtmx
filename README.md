# GTMx

A premium outreach workspace for sellers who value every client conversation. Personal tool first (Hugo is test user one).

## Run locally

```bash
pnpm install
pnpm db:seed        # 3,000 fake Finnish accounts into the embedded PGlite DB (.data/pglite)
pnpm dev            # http://localhost:3000
pnpm test
```

No accounts or secrets are needed: the database is embedded PGlite, and Microsoft 365 and AI are stubbed
(`GTMX_M365_MODE=stub`, `GTMX_AI_MODE=stub`). Set `DATABASE_URL` to use a real Postgres/Supabase instance.
Stop `pnpm dev` before running `pnpm db:seed` (PGlite allows one process per data directory).

## Layout

| Path | Owner | What |
| --- | --- | --- |
| `src/app/(app)/**`, `src/components/**`, `src/styles/**`, `public/`, `src/lib/mock/**` | front end | Pages, design system, PWA |
| `src/app/api/**`, `src/server/**`, `drizzle/**`, `scripts/**` | back end | API, DB schema, import, integrations |
| `src/lib/types.ts` | shared | Domain types (client-safe) |

Sample import files with invented data: `samples/accounts.xlsx`, `samples/accounts.csv`, `samples/contacts.csv` (`npx tsx scripts/make-samples.ts 300` regenerates them).

See `docs/DATA_MODEL.md`, `docs/API.md` and `docs/DECISIONS.md`.

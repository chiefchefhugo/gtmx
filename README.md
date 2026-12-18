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

## Deploy (private web link)

Free Vercel (Hobby) + Neon Postgres, invented demo data, AI and Microsoft 365 in demo mode, locked by your passphrase,
never indexed. **Step-by-step for non-developers: [`docs/DEPLOY.md`](docs/DEPLOY.md)** (import this repo in Vercel,
paste three variables, add Neon from the Storage tab, redeploy).

| Variable | Value |
| --- | --- |
| `GTMX_SECRET` | Any random string, 20+ characters (password manager). Required on hosted deploys. |
| `GTMX_OWNER_PASSPHRASE` | Your sign-in sentence, 12+ characters. Applied once; can be removed afterwards. |
| `GTMX_DEMO` | `1` seeds 600 invented accounts on the first build only (`GTMX_DEMO_ACCOUNTS` to change). |
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | Set by the Neon integration. Do not type them. |

One-click alternative (copies the repo into a new GitHub repo and creates the Neon database in the same flow; the copy
does not receive later updates from this repo):

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fchiefchefhugo%2Fgtmx%2Ftree%2Fmain&project-name=gtmx&repository-name=gtmx-app&env=GTMX_SECRET,GTMX_OWNER_PASSPHRASE,GTMX_DEMO&envDefaults=%7B%22GTMX_DEMO%22%3A%221%22%7D&envDescription=GTMX_SECRET%3A%20any%20random%20string%20of%2020%2B%20characters.%20GTMX_OWNER_PASSPHRASE%3A%20your%20sign-in%20sentence%2C%2012%2B%20characters.%20GTMX_DEMO%3D1%20adds%20invented%20demo%20data%20once.&envLink=https%3A%2F%2Fgithub.com%2Fchiefchefhugo%2Fgtmx%2Fblob%2Fmain%2Fdocs%2FDEPLOY.md&products=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22neon%22%2C%22productSlug%22%3A%22neon%22%2C%22protocol%22%3A%22storage%22%7D%5D)

## Access and security (m365 stream)

- **Sign-in gate.** Production builds (`pnpm build && pnpm start:local`) require sign-in: on first run you choose a
  passphrase at `/signin` (hosted deploys: from `GTMX_OWNER_PASSPHRASE` instead, no setup screen); sessions last 30 days from last use. `pnpm dev` and `pnpm test` run with the gate off.
  Force it either way with `GTMX_AUTH=on|off`. Public without sign-in: `/api/health`, `/signin`, the teammate
  request form `/r/[token]` and `/api/requests/[token]`, static assets.
- **Run on a work computer** with `pnpm start:local` (listens on 127.0.0.1 only).
- **Microsoft 365** stays off (`GTMX_M365_MODE=stub`) until IT registers the app. Then set `GTMX_M365_MODE=graph`,
  `GTMX_M365_TENANT_ID`, `GTMX_M365_CLIENT_ID` (and optionally `GTMX_M365_CLIENT_SECRET`) and connect in Settings.
  GTMx only reads; nothing is ever sent.
- Tokens are encrypted with `GTMX_ENCRYPTION_KEY`, a key derived from `GTMX_SECRET`, or a generated `.data/gtmx.key` (local only). Back up `.data/` as a whole.
- Settings (`/settings`, avatar menu): profile, Microsoft 365, AI, data export / erase, passphrase, sign out everywhere.
- For IT: [`docs/SECURITY.md`](docs/SECURITY.md) (threat model, Azure app registration, data flows).

## Write with your own Claude (mcp stream)

GTMx is also a remote MCP server: add it to your own Claude app as a custom connector (Claude: Customize, Connectors,
Add custom connector, paste the address from GTMx Settings, Claude connector) and say "Use GTMx to write a follow-up
to Juha at Vesi". Claude gets GTMx's brief and rules, writes, checks the draft with GTMx and saves it here as a draft.
Nothing is sent; each person connects their own Claude. **Guide: [`docs/CONNECTOR.md`](docs/CONNECTOR.md).**
In-app AI drafts remain available with your own API key (`docs/INTELLIGENCE.md`).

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

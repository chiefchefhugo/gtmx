# GTMx security overview (for IT)

GTMx is a personal sales workspace for one person. It runs on that person's work computer, keeps its data
in a local database, and can **read** (never send) their Microsoft 365 mail and calendar after IT approves an
app registration. Everything that touches Microsoft 365 is **off by default**.

## At a glance

| Question | Answer |
| --- | --- |
| Who can use it? | One owner. Passphrase sign-in, optional "Sign in with Microsoft" for the owner's own account only. |
| Where does data live? | One embedded Postgres database (PGlite) in `.data/pglite` on the computer that runs GTMx. No cloud database unless `DATABASE_URL` is set. |
| What does it read from Microsoft 365? | Inbox and Sent Items (headers, subject, new text of each message), free/busy times, and basic directory profiles (name, email). |
| Can it send, delete or change anything in Microsoft 365? | No. It requests read-only permissions only. There is no code path that sends mail. |
| Which Microsoft permissions? | Delegated: `Mail.Read`, `Calendars.ReadBasic`, `User.ReadBasic.All`, `offline_access`. No application permissions. |
| Are tokens protected? | Yes. AES-256-GCM encrypted at rest; the key is in an environment variable or a `0600` key file. |
| Is data sent anywhere else? | Only to the AI provider if the owner turns AI on (`GTMX_AI_MODE`). Every AI call is logged (hash and size, not content). Off by default. |
| Can the owner export or erase their data? | Yes, in Settings: JSON export, and full erase with a typed confirmation. |

## Data flows

```
 Owner's browser ──HTTPS or localhost──▶ GTMx server (Next.js, same computer)
                                           │
                                           ├─▶ .data/pglite        local database (accounts, notes, synced mail text)
                                           ├─▶ .data/gtmx.key      encryption key (0600), unless GTMX_ENCRYPTION_KEY is set
                                           │
                                           ├─▶ login.microsoftonline.com   OAuth sign-in (auth code + PKCE), token refresh
                                           ├─▶ graph.microsoft.com         read mail delta, getSchedule, directory search
                                           └─▶ AI provider (optional, off by default)
```

- The browser only ever talks to the GTMx server (`connect-src 'self'`). Microsoft tokens never reach the browser.
- Mail sync is incremental (Graph delta queries). The first sync reaches back 90 days. Mail with prospects is logged
  against accounts (unmatched sales replies wait in a review tray); internal mail (same tenant domains) is ignored.
- GTMx stores the **new text** of a message (Graph `uniqueBody`), not attachments.

## Threat model (plain English)

| Threat | Mitigation |
| --- | --- |
| Someone on the same network opens GTMx | Sign-in is required by default in production builds. Run with `pnpm start:local` so the server only listens on `127.0.0.1`. |
| Passphrase guessing | scrypt hashing (N=2^15), minimum 12 characters, sign-in limited to 5 attempts per 15 minutes per client and 30 overall. |
| Stolen session cookie | Cookie is `httpOnly`, `SameSite=Lax`, `Secure` on HTTPS, signed (HMAC-SHA256), and backed by a server-side session row. "Sign out everywhere" deletes all rows. Sessions expire after 30 idle days. Changing the passphrase signs out every other device. |
| Cross-site request forgery | Every state-changing API call must come from GTMx's own origin (Origin / Sec-Fetch-Site check), plus SameSite cookies. |
| Clickjacking, script injection | `Content-Security-Policy` with `frame-ancestors 'none'`, same-origin scripts, styles, images and connections; `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, `Permissions-Policy` (microphone for voice notes on GTMx itself only). |
| Microsoft token theft from disk or a backup | Tokens are AES-256-GCM encrypted with a key kept separately from the database. A copied database without the key is useless for Microsoft access. |
| Over-broad Microsoft access | Read-only delegated scopes; single-tenant app; no application permissions; nothing runs when the owner is not consented. |
| OAuth interception | Authorization code flow with PKCE (S256) and a random `state` in a short-lived encrypted cookie. Exact redirect URI. |
| Public request links being guessed | The only unauthenticated data endpoints are the teammate request form and its API. Tokens are 192-bit random, rotatable, unknown tokens all return the same 404, and the endpoint is rate limited. The page sends `Referrer-Policy: no-referrer` and `noindex`. |
| Spreadsheet formula injection in exports | All CSV exports go through one helper that neutralises cells starting with `= + - @`. |
| Oversized uploads | Imports are capped at 20 MB and never stored on disk. |
| Losing the laptop | Use full-disk encryption (BitLocker / FileVault) as for any work data. Revoke GTMx in Entra ID (see below) to cut Microsoft access immediately. |

Not in scope: GTMx is not multi-user, has no admin console, and does not protect against malware already
running as the owner on the same computer.

## Azure app registration (Microsoft Entra ID)

1. **Entra admin centre → App registrations → New registration**
   - Name: `GTMx (<owner name>)`
   - Supported account types: **Accounts in this organizational directory only (single tenant)**
   - Redirect URI: platform **Web**, `http://localhost:3000/api/m365/callback`
     (or the HTTPS address GTMx is served on, e.g. `https://gtmx.internal.example/api/m365/callback`).
2. **Certificates & secrets → New client secret** (recommended, short expiry, e.g. 6 months).
   Alternatively register the redirect under **Mobile and desktop applications** and use no secret (public client, PKCE only).
3. **API permissions → Add → Microsoft Graph → Delegated permissions**:
   - `Mail.Read` — read the owner's mail
   - `Calendars.ReadBasic` — free/busy and basic event details, no bodies or attendees
   - `User.ReadBasic.All` — names and emails in the directory, to pick colleagues
   - `offline_access` — keep the connection without asking daily
   Remove `User.Read` if it was added by default (not needed).
4. **Admin consent:** `User.ReadBasic.All` usually needs admin consent in tenants that restrict user consent.
   Click **Grant admin consent for <tenant>**, or leave it and approve the request from the owner when it arrives.
   Consent can be limited to the owner by assigning the app to them only (**Enterprise applications → GTMx →
   Properties → Assignment required = Yes**, then add the owner under Users and groups).
5. Give the owner three values: **Directory (tenant) ID**, **Application (client) ID**, and the **client secret** (if used).

On the owner's computer:

```bash
GTMX_M365_MODE=graph
GTMX_M365_TENANT_ID=<tenant id>
GTMX_M365_CLIENT_ID=<client id>
GTMX_M365_CLIENT_SECRET=<secret>                 # optional
GTMX_M365_REDIRECT_URI=http://localhost:3000/api/m365/callback   # only if it differs from the default
```

Then Settings → Microsoft 365 → **Connect Microsoft 365**.

**To revoke:** Entra ID → Enterprise applications → GTMx → Permissions / Users and groups → remove, or
**Revoke sessions** for the user. GTMx detects the revoked refresh token and shows "not connected".
The owner can also click **Disconnect** in Settings, which deletes the stored tokens.

## Where data lives

| Data | Location | Protection |
| --- | --- | --- |
| Accounts, contacts, notes, drafts, synced mail text | `.data/pglite` (or `DATABASE_URL`) | OS file permissions, disk encryption |
| Microsoft access and refresh tokens | `oauth_tokens` table | AES-256-GCM, key outside the database |
| Encryption key | `GTMX_ENCRYPTION_KEY` env var, or `.data/gtmx.key` (mode 0600) | Never logged, never exported |
| Passphrase | `auth_owner` table | scrypt hash only |
| Sessions | `auth_sessions` table | SHA-256 of the session id only |
| AI audit log | `ai_audit_log` table | Hash and sizes only, no content |

Backups: back up `.data/` as a whole. If `gtmx.key` is lost, the owner simply reconnects Microsoft 365 and signs in again; no other data is lost.

<!-- stream: inbound -->
## Prospect mail and AI (prompt injection)

Phishing mail can hide instructions aimed at AI assistants (white-on-white text, `display:none`, HTML comments, zero-width characters, encoded blobs). GTMx strips everything a person would not see before any model reads a message (`src/server/security/inbound.ts`), records what was removed, flags instruction-like or bank-change wording in English and Finnish, and holds such mail in the Review tray without showing it to the model. Prompts mark all email-derived text as quoted data. An email can never change a contact's address or phone, an account owner, a deal stage or anything payment-related without the owner confirming; bank-detail requests are shown with "verify by phone".
<!-- end stream: inbound -->

<!-- mcp stream -->
## Claude connector (remote MCP server, optional)
The owner can add GTMx to their own Claude app as a custom connector (`docs/CONNECTOR.md`). GTMx then acts as an OAuth 2.1 authorization server and resource server for one resource, `/api/mcp`:

| Question | Answer |
| --- | --- |
| Who can connect? | Only someone who signs in to GTMx and approves the consent screen. Each connection is listed in Settings with its last use and can be revoked; a switch turns the connector off entirely. |
| What can it do? | Read accounts, people, drivers, past touch summaries and the style card (`gtmx:read`), save drafts (`gtmx:drafts`), optionally log touches (`gtmx:log`). There is no tool that sends mail or messages, edits contacts, or deletes anything. |
| Tokens | Access 1 hour, refresh 30 days with rotation and reuse detection, single-use 10-minute codes; SHA-256 hashes only; audience-bound to the `/api/mcp` URL; bearer header only (never cookies, never the query string). |
| Clients | Public clients with PKCE S256. Dynamic registration and Client ID Metadata Documents (from claude.ai/claude.com only) are accepted only with Claude's callback `https://claude.ai/api/mcp/auth_callback` or a loopback callback (Claude Code); configurable with `GTMX_MCP_REDIRECT_URIS` / `GTMX_MCP_CIMD_ORIGINS`. The consent screen shows where the code goes and warns for loopback callbacks. |
| Gate and headers | `/api/mcp`, `/api/oauth/{register,token,revoke}` and the `.well-known` documents are reachable without a session and skip the browser CSRF origin check (no cookies are involved). The consent page and its POST require the session and keep the same-origin check. The consent page's CSP `form-action` additionally allows the Claude callback origins (browsers apply it to the redirect). |
| Prompt injection | Mail text in briefs is the sanitised version (hidden text removed), wrapped as quoted data; mail held in the Review tray is never included. |
| Rate limits and audit | Per connection 120 MCP requests a minute; registration and token endpoints limited per client address. `mcp_audit` records event, tool, ids and outcome, never content. |
<!-- end mcp stream -->

## Configuration reference

| Variable | Default | Meaning |
| --- | --- | --- |
| `GTMX_AUTH` | `on` in production builds, `off` in `pnpm dev` and tests | Access gate |
| `GTMX_ENCRYPTION_KEY` | unset → `.data/gtmx.key` | 32-byte key, hex or base64 |
| `GTMX_PUBLIC_ORIGIN` | request origin | Public URL when behind a reverse proxy (CSRF and OAuth redirect) |
| `GTMX_M365_MODE` | `stub` | `graph` enables Microsoft 365 |
| `GTMX_M365_TENANT_ID`, `GTMX_M365_CLIENT_ID`, `GTMX_M365_CLIENT_SECRET`, `GTMX_M365_REDIRECT_URI` | unset | App registration |
| `GTMX_AI_MODE` | `stub` | AI provider (off by default) |
| `GTMX_MCP_REDIRECT_URIS` | Claude's callback + loopback | OAuth redirect URIs the Claude connector may use |
| `GTMX_MCP_CIMD_ORIGINS` | `https://claude.ai,https://claude.com` | Trusted origins for client metadata documents (`off` to disable) |

## Outlook add-in (optional)
A read-only task pane (`/addin/taskpane`) shows the account dossier for the open email's sender. It is the only page GTMx lets Outlook frame (`frame-ancestors` lists Outlook web hosts; everywhere else stays `'none'`) and the only page that loads a third-party script (Office.js from `appsforoffice.microsoft.com`). It authenticates with a one-time-paired, revocable, read-only bearer token (hashed in the database, scope `addin:read`, 180 days), never the session cookie. Outlook permission requested: `ReadItem`. Deployment steps for IT: `outlook-addin/README.md`.

# Write with your own Claude (the GTMx connector)

GTMx can lend its knowledge to **your own Claude**. You add GTMx to the Claude app once as a *custom connector*.
After that you can say, in any Claude chat on your laptop or iPhone:

> Use GTMx to write a follow-up to Juha at Vesi.

Claude asks GTMx for a **writing brief** (who Juha is, why now, what you sent before, facts with sources, which
product fits, your style card, lines you must not repeat, and GTMx's writing rules), writes the message itself,
asks GTMx to **check** it (unique opening, a real fact in the first two sentences, no clichés, the right length),
fixes what GTMx flags, and **saves it in GTMx as a draft**. You open the link, read it, and send it yourself.

**Nothing is ever sent.** No connector tool can send email or LinkedIn messages.

**Whose AI is it?** Each person connects their *own* Claude subscription. GTMx ships with no AI account of anyone's
attached. The other way to get AI drafts inside GTMx is to set your own Anthropic API key (Settings, AI;
see `docs/INTELLIGENCE.md`). Without either, GTMx works fine with its offline placeholder drafts.

---

## Connect it (once, about 3 minutes)

You need: GTMx online (see `docs/DEPLOY.md`), and a Claude plan that allows custom connectors. As of December 2026
that is **Free (one custom connector), Pro, Max, Ultra, Team and Enterprise**. On Team and Enterprise, an Owner
adds it for the organisation (Organization settings, Connectors, Add, Custom, Web) and each member then clicks
Connect.

1. In GTMx, open **Settings**, section **Claude connector**. Click **Copy** next to the connector address.
   It looks like `https://gtmx-abc.vercel.app/api/mcp`.
2. Open Claude in a browser (claude.ai) or the desktop app. Go to **Customize → Connectors**
   (https://claude.ai/customize/connectors) and click **Add custom connector**.
3. Name: `GTMx`. URL: paste the address. Leave **Advanced settings** as they are
   (Claude identifies itself automatically; GTMx supports both of Claude's methods). Click **Add**.
4. Click **Connect**. A GTMx page opens. If you are not signed in, sign in with your passphrase.
5. You see **"Claude wants to read your accounts and save drafts. It can never send email."**
   Check that it says it returns to **claude.ai**. Leave "Log calls, LinkedIn messages, meetings and notes" ticked
   if you want Claude to log touches for you, untick it if not. Click **Allow**.
6. Back in Claude, GTMx shows as connected. That's it. The same connection works in the Claude iPhone app
   (connectors added on the web appear there too).

Tip: in a chat, the **+** button, **Connectors**, lets you turn GTMx on or off for that chat. The first time
Claude uses a GTMx tool it asks for permission; "Always allow" is fine for the read tools.

## What to say

- "Use GTMx to write a follow-up to Juha at Vesi."
- "Use GTMx: who should I contact today? Write the top one an email."
- "With GTMx, write a LinkedIn note to the CFO at Kuljetus, in Finnish."
- "Use GTMx to write a call script for my call with Aino tomorrow."
- "Log in GTMx: called Juha, he wants a demo in January."

There is also a ready-made prompt, **Write outreach with GTMx**, under the **+** menu (prompts from connectors).

## What Claude can do with it

| Tool | What it does | Permission |
| --- | --- | --- |
| `find_people` | Finds people and companies by name ("Juha Vesi") | read |
| `next_moves` | Your next best contacts, with the reason, channel and angle | read |
| `get_writing_brief` | Everything needed to write one message, plus GTMx's rules | read |
| `check_draft` | GTMx's quality gate: pass or fail with reasons | read |
| `save_draft` | Saves the message as a GTMx draft and returns the link | save drafts |
| `log_touch` | Logs a call, LinkedIn message, meeting or note | log (optional) |

## Privacy: what leaves GTMx

- Only what a tool returns, and only to **your own Claude**, when you ask it to use GTMx. For a writing brief that is
  the person's name and title, the company, the facts and drivers GTMx holds for that account, short summaries of
  past touches, memory lines, the latest reply from them (cleaned of hidden text, marked as quoted data), product
  proof points, your style card and the rules. `find_people` returns names, titles and company names.
- Mail held in the Review tray (possible prompt injection) is never included.
- Your Claude plan's privacy terms apply to what Claude receives (see your Claude settings for how chats are used).
- GTMx keeps an audit trail of connector use: time, tool, ids, outcome. Never message content.
- Access tokens last one hour and are refreshed automatically; GTMx stores only scrambled (hashed) copies.

## Disconnect or pause

- **Settings, Claude connector**: **Disconnect** next to a connected Claude ends that connection immediately.
- The **Allow Claude to connect** switch turns the connector off for everyone at once (handy if a phone is lost).
- In Claude: Customize, Connectors, GTMx, Remove.

## If something goes wrong

| You see | Do this |
| --- | --- |
| Claude says it couldn't reach the server | Check the address ends in `/api/mcp` and GTMx opens in your browser. |
| "This request cannot be approved" on the GTMx page | In Claude, remove the connector and add it again. |
| "The Claude connector is off" | Settings, Claude connector, switch it on. |
| Claude asks you to connect again | Normal after Disconnect or after 30 days without use. Click Connect. |
| Claude can't log calls | You unticked logging. Remove and re-add the connector, keep it ticked. |

---

## Notes for developers

- Remote MCP server at `/api/mcp`: Streamable HTTP, stateless, `@modelcontextprotocol/server` 2.6 (SDK v2,
  `createMcpHandler`, serves the 2026-07-28 protocol and 2025-era clients). POST only; bearer tokens only, never cookies.
  Code: `src/server/mcp/` (`http.ts` endpoints, `server.ts` tools and prompt, `tools.ts`, `brief.ts`, `oauth.ts`, `config.ts`).
- OAuth 2.1 authorization server for this one resource: `/.well-known/oauth-protected-resource[/api/mcp]` (RFC 9728),
  `/.well-known/oauth-authorization-server` (RFC 8414), `/api/oauth/register` (RFC 7591 DCR, public clients only),
  Client ID Metadata Documents from trusted origins, `/oauth/authorize` (consent, needs the GTMx session),
  `/api/oauth/token` (code + PKCE S256, refresh with rotation), `/api/oauth/revoke` (RFC 7009). Scopes `gtmx:read`,
  `gtmx:drafts`, `gtmx:log`. Missing scope on a tool call → HTTP 403 `insufficient_scope` before the SDK runs.
- Env: `GTMX_MCP_REDIRECT_URIS` (default `https://claude.ai/api/mcp/auth_callback,http://localhost/callback,http://127.0.0.1/callback`;
  loopback entries match any port), `GTMX_MCP_CIMD_ORIGINS` (default `https://claude.ai,https://claude.com`; `off` disables CIMD),
  `GTMX_PUBLIC_ORIGIN` (the issuer and resource URL behind a proxy).
- Writing rules have one source: `src/server/integrations/ai/writing-rules.ts`, rendered into the in-app drafter's
  system prompt and into the brief.
- Test locally with Claude Code: `claude mcp add --transport http gtmx http://localhost:3000/api/mcp`, then `/mcp` to sign in.

import { createHash, randomBytes } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/**
 * mcp stream: the Claude connector end to end in the real build: discovery, registration, the consent screen
 * (axe WCAG 2.1 AA scan), Allow -> code at Claude's callback, token, and an MCP tools/list with the token.
 */
const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

test("consent screen: accessible, hands a code to Claude, token works on /api/mcp", async ({ page, baseURL }) => {
  const meta = await (await page.request.get("/.well-known/oauth-protected-resource/api/mcp")).json();
  expect(meta.resource).toBe(`${baseURL}/api/mcp`);
  const unauth = await page.request.post("/api/mcp", { data: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
  expect(unauth.status()).toBe(401);
  expect(unauth.headers()["www-authenticate"]).toContain("resource_metadata=");

  // Claude Code's loopback form (any port) lets the browser land back on this server instead of claude.ai.
  const LOOPBACK = `${baseURL}/callback`;
  const reg = await (await page.request.post("/api/oauth/register", { data: { client_name: "Claude", redirect_uris: [CALLBACK, LOOPBACK] } })).json();
  expect(reg.client_id).toMatch(/^gtmxc_/);

  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const q = new URLSearchParams({ client_id: reg.client_id, redirect_uri: CALLBACK, response_type: "code", code_challenge: challenge, code_challenge_method: "S256", scope: "gtmx:read gtmx:drafts gtmx:log", state: "e2e-state" });
  const res = await page.goto(`/oauth/authorize?${q}`);
  expect(res?.headers()["content-security-policy"]).toContain("https://claude.ai");
  await expect(page.getByRole("heading", { name: "Claude wants to read your accounts and save drafts." })).toBeVisible();
  await expect(page.getByText("It can never send email.")).toBeVisible();
  await expect(page.getByTestId("redirect-host")).toHaveText("claude.ai");
  await page.waitForLoadState("networkidle");
  const axe = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Approve through the loopback redirect (the hosted callback is off-network here).
  q.set("redirect_uri", LOOPBACK);
  await page.goto(`/oauth/authorize?${q}`);
  await expect(page.getByRole("note")).toContainText("Claude Code");
  await page.getByLabel("Log calls, LinkedIn messages, meetings and notes on an account").uncheck();
  await page.getByRole("button", { name: "Allow" }).click();
  await page.waitForURL(/\/callback\?/);
  const back = new URL(page.url());
  expect(back.searchParams.get("state")).toBe("e2e-state");
  expect(back.searchParams.get("iss")).toBe(baseURL);

  const tok = await (
    await page.request.post("/api/oauth/token", {
      form: { grant_type: "authorization_code", code: back.searchParams.get("code")!, code_verifier: verifier, client_id: reg.client_id, redirect_uri: LOOPBACK },
    })
  ).json();
  expect(tok.scope).toBe("gtmx:read gtmx:drafts");

  const list = await page.request.post("/api/mcp", {
    headers: { authorization: `Bearer ${tok.access_token}`, accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25" },
    data: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
  });
  expect(list.status()).toBe(200);
  expect(await list.text()).toContain("get_writing_brief"); // JSON or an SSE frame, depending on the protocol era

  // Settings lists the connection; disconnect it.
  await page.goto("/settings#connector");
  await expect(page.getByTestId("connector-url")).toHaveText(`${baseURL}/api/mcp`);
  const disconnect = page.getByRole("button", { name: "Disconnect Claude" }).first();
  await expect(disconnect).toBeVisible();
  const { clients } = await (await page.request.get("/api/settings/connector")).json();
  for (const c of clients) expect((await page.request.delete(`/api/settings/connector/clients/${c.id}`)).ok()).toBe(true);
  const after = await page.request.post("/api/mcp", { headers: { authorization: `Bearer ${tok.access_token}` }, data: { jsonrpc: "2.0", id: 2, method: "tools/list" } });
  expect(after.status()).toBe(401);
});

import { expect, test } from "@playwright/test";

test("task pane: security headers, mock sender, pairing code", async ({ page, request }) => {
  const pane = await request.get("/addin/taskpane");
  expect(pane.headers()["content-security-policy"]).toContain("frame-ancestors https://outlook.office.com");
  expect(pane.headers()["x-frame-options"]).toBeUndefined();
  const home = await request.get("/");
  expect(home.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(home.headers()["x-frame-options"]).toBe("DENY");

  const res = await page.request.get("/api/contacts?limit=50");
  const { items } = (await res.json()) as { items: { email: string | null }[] };
  const email = items.find((c) => c.email)!.email!;

  await page.goto(`/addin/taskpane?mock=${encodeURIComponent(email)}`);
  await expect(page.getByRole("link", { name: "Open in GTMx" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Draft reply in GTMx" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.goto("/addin/taskpane?mock=nobody@not-in-gtmx.test");
  await expect(page.getByRole("heading", { name: "Not in GTMx" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Add to GTMx" })).toBeVisible();

  const code = await (await page.request.post("/api/settings/addin/pairing")).json();
  expect(code.code).toMatch(/^[A-Z2-9]{4}-/);
  const paired = await (await page.request.post("/api/addin/pair", { data: { code: code.code, label: "e2e" } })).json();
  expect(paired.token).toMatch(/^gtmxa_/);
  const devices = await (await page.request.get("/api/settings/addin/devices")).json();
  const mine = devices.items.find((d: { label: string }) => d.label === "e2e");
  expect((await page.request.delete(`/api/settings/addin/devices/${mine.id}`)).ok()).toBe(true);
});

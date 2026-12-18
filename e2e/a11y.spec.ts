import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * WCAG 2.1 AA scan (axe-core) of every main screen, desktop and phone.
 * Fails on any violation; the message lists rule, impact and the first offending nodes.
 */
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

async function scan(page: Page, label: string) {
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const report = r.violations.map(
    (v) => `${v.id} (${v.impact}) ${v.help}\n${v.nodes.slice(0, 4).map((n) => `    ${n.target.join(" ")}: ${n.failureSummary?.split("\n")[1]?.trim() ?? ""}`).join("\n")}`,
  );
  expect(report, `${label}\n${report.join("\n")}`).toEqual([]);
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  // Let entrance animations finish so contrast is measured at full opacity.
  await page.waitForTimeout(500);
}

const ROUTES = ["/", "/accounts", "/drafts", "/drafts/new", "/team", "/pipeline", "/briefs", "/import", "/settings", "/settings/drivers", "/signin"];

for (const route of ROUTES) {
  test(`axe ${route}`, async ({ page }) => {
    await page.goto(route);
    await settle(page);
    await scan(page, route);
  });
}

test("axe account dossier, draft letter, brief, request form", async ({ page }) => {
  const { items } = (await (await page.request.get("/api/contacts?limit=20")).json()) as { items: { id: string; accountId: string; email: string | null }[] };
  const c = items.find((x) => x.email)!;
  await page.goto(`/accounts/${c.accountId}`);
  await settle(page);
  await scan(page, "dossier");

  await page.goto(`/drafts/new?contactId=${c.id}`);
  await expect(page.getByRole("textbox", { name: "Message" })).not.toHaveValue("", { timeout: 20_000 });
  await settle(page);
  await scan(page, "letter");

  await page.goto("/briefs");
  await page.locator('main a[href^="/briefs/"]').filter({ hasText: /accounts/ }).first().click();
  await settle(page);
  await scan(page, "brief");

  const team = (await (await page.request.get("/api/team")).json()) as { items: { requestLinkToken: string | null }[] };
  const token = team.items.find((m) => m.requestLinkToken)?.requestLinkToken;
  if (token) {
    await page.goto(`/r/${token}`);
    await settle(page);
    await scan(page, "request form");
  }
});

test("axe command palette open", async ({ page }) => {
  await page.goto("/");
  await settle(page);
  await page.keyboard.press("ControlOrMeta+K");
  await page.getByRole("combobox").fill("oy");
  await page.getByRole("option").first().waitFor();
  await page.waitForTimeout(300);
  await scan(page, "palette");
});

test("keyboard: skip link and visible focus ring", async ({ page, isMobile }) => {
  test.skip(!!isMobile, "keyboard flow is desktop");
  await page.goto("/");
  await settle(page);
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  const outline = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const s = getComputedStyle(el);
    return { inMain: !!el.closest("main, [aria-label=\"Demo workspace\"]"), width: s.outlineWidth, style: s.outlineStyle };
  });
  expect(outline.inMain).toBe(true);
  expect(outline.style).not.toBe("none");
  expect(parseFloat(outline.width)).toBeGreaterThanOrEqual(2);
});

test("reduced motion: no slide transforms", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await settle(page);
  await page.getByRole("navigation", { name: "Main" }).filter({ visible: true }).getByRole("link", { name: /Accounts/ }).click();
  await expect(page).toHaveURL(/\/accounts/);
  const names = await page.evaluate(() =>
    document.getAnimations().map((a) => (a as CSSAnimation).animationName ?? "").filter((n) => n && n !== "gtmx-fade"),
  );
  expect(names).toEqual([]);
});

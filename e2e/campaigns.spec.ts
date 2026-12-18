import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Campaigns journey (stream: campaigns): pick an audience, see who is in and who is left out,
 * start, open rows one at a time (each draft written then), log a send, read the results.
 * Desktop starts from a business driver and works the keyboard; phone starts from a custom
 * audience and works one-handed with the bottom bar.
 */
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 1024;

async function axe(page: Page, label: string) {
  await page.waitForTimeout(400);
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const report = r.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(", ")}`);
  expect(report, label).toEqual([]);
}

test("campaign: audience, run sheet, mark sent, results", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/campaigns");
  await expect(page.getByRole("heading", { name: "Campaigns", level: 1 })).toBeVisible();
  await axe(page, "/campaigns");

  if (isPhone(page)) {
    await page.locator("label").filter({ hasText: /^Finland/ }).first().click();
    await page.getByRole("button", { name: "Preview the audience" }).click();
    await expect(page).toHaveURL(/country=FI/);
  } else {
    await page.getByRole("link", { name: /Reach →/ }).first().click();
    await expect(page).toHaveURL(/driver=/);
  }

  // Audience ledger: counts and the start button.
  await expect(page.getByText(/people to write to|person to write to/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "In the campaign" })).toBeVisible();
  await axe(page, "audience");
  const start = page.getByRole("button", { name: /^Start with \d+/ });
  await expect(start).toBeEnabled();
  await start.click();
  await page.waitForURL(/\/campaigns\/[0-9a-f-]{36}$/);
  const progress = page.getByTestId("progress");
  await expect(progress).toContainText(/^0 of \d+ sent · 0 replies · 0 meetings/);

  if (isPhone(page)) {
    await page.getByRole("navigation", { name: "Queue" }).getByRole("button").first().click();
    await expect(page.getByLabel("Message")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Sent", exact: true }).click();
  } else {
    // The first row is written as soon as it is selected; J moves on and writes the next.
    await expect(page.getByLabel("Message")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByLabel("Message")).not.toHaveValue("");
    await axe(page, "run sheet");
    await page.keyboard.press("s");
  }
  const dialog = page.getByRole("dialog", { name: /Follow up when/ });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Mark as sent" }).click();
  await expect(dialog).toBeHidden();
  if (isPhone(page)) await page.getByRole("button", { name: /← Queue · 1 of/ }).click();
  await expect(progress).toContainText(/^1 of \d+ sent/);

  await page.getByRole("tab", { name: "Results" }).click();
  await expect(page.getByRole("heading", { name: "By country" })).toBeVisible();
  await expect(page.locator("dl dd").first()).toHaveText("1");
  expect(errors).toEqual([]);
});

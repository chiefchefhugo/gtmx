import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

/**
 * Smoke suite: the main journeys, on desktop (1440) and phone (iPhone 16, 393).
 * Data is invented (e2e/prepare-db.ts). AI runs in stub mode, so drafts are deterministic.
 */

type Account = { id: string; name: string };
type Contact = { id: string; accountId: string; fullName: string; firstName: string | null; email: string | null };

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 1024;

async function firstAccountWithEmailContact(page: Page): Promise<{ account: Account; contact: Contact }> {
  const res = await page.request.get("/api/contacts?limit=50");
  const { items } = (await res.json()) as { items: Contact[] };
  // Each project writes to a different contact so one run never satisfies the other's assertions.
  const withEmail = items.filter((c) => c.email && c.firstName);
  const contact = withEmail[test.info().project.name === "phone" ? 1 : 0];
  if (!contact) throw new Error("seed has no contact with an email");
  const acc = (await (await page.request.get(`/api/accounts/${contact.accountId}`)).json()) as Account & { account?: Account };
  return { account: acc.account ?? acc, contact };
}

async function openPalette(page: Page) {
  if (isPhone(page)) await page.getByRole("button", { name: "Search" }).click();
  else await page.keyboard.press("ControlOrMeta+K");
  const dialog = page.getByRole("dialog", { name: "Command palette" });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("Today loads", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/Good (morning|afternoon|evening)/);
  await expect(page.getByRole("heading", { name: "Due back" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" }).filter({ visible: true }).getByRole("link", { name: /Today/ })).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("Cmd+K search opens an account dossier", async ({ page }) => {
  const res = await page.request.get("/api/accounts?limit=5&sort=name");
  const { items } = (await res.json()) as { items: Account[] };
  const target = items[0];
  await page.goto("/");
  const dialog = await openPalette(page);
  await dialog.getByRole("combobox").fill(target.name.split(" ").slice(0, 2).join(" "));
  const option = dialog.getByRole("option", { name: new RegExp(target.name) }).first();
  await expect(option).toBeVisible();
  await option.click();
  await expect(page).toHaveURL(new RegExp(`/accounts/${target.id}`));
  await expect(page.getByRole("heading", { level: 1 })).toContainText(target.name);
});

test("Account dossier shows people and timeline", async ({ page }) => {
  const { account, contact } = await firstAccountWithEmailContact(page);
  await page.goto(`/accounts/${account.id}`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(account.name);
  await expect(page.getByText(contact.fullName).first()).toBeVisible();
  await expect(page.locator("main")).toBeVisible();
});

test("Draft: compose, regenerate, mark as sent, follow-up appears on Today", async ({ page }) => {
  const { contact } = await firstAccountWithEmailContact(page);
  await page.goto(`/drafts/new?contactId=${contact.id}`);
  const body = page.getByRole("textbox", { name: "Message" });
  await expect(body).toBeVisible({ timeout: 20_000 });
  await expect(body).not.toHaveValue("", { timeout: 20_000 });

  // Regenerate (tools panel on desktop, "Rewrite" in the phone action bar).
  if (isPhone(page)) await page.getByRole("button", { name: "Rewrite", exact: true }).click();
  else await page.getByRole("button", { name: /^Regenerate/ }).click();
  await expect(page.getByRole("button", { name: "Version 2" })).toBeVisible({ timeout: 20_000 });

  await page.getByRole("button", { name: /^(Mark as sent|Log call)/ }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("radio", { name: "+3 days" }).click();
  await dialog.getByRole("button", { name: /^(Mark as sent|Log the call|Mark the LinkedIn note sent)$/ }).click();
  // The dialog itself previews "Follow-up on ..."; wait until the save finished and it closed
  // (with real Postgres the Today query can otherwise race the insert).
  await expect(dialog).toBeHidden({ timeout: 20_000 });
  await expect(page.getByText(/Follow-up on .+\./).first()).toBeVisible();

  await page.goto("/");
  const due = page.locator("section", { has: page.getByRole("heading", { name: "Due back" }) });
  await expect(due.getByText(contact.fullName).first()).toBeVisible();
});

test("Today: done shows a toast with Undo that brings the row back", async ({ page, isMobile }) => {
  test.skip(!!isMobile, "row actions are hover controls on desktop");
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const due = page.locator("section", { has: page.getByRole("heading", { name: "Due back" }) });
  const done = due.getByRole("button", { name: /^Mark .* done$/ }).first();
  const label = (await done.getAttribute("aria-label"))!;
  const who = label.replace(/^Mark /, "").replace(/ done$/, "");
  await due.getByRole("link", { name: new RegExp(who) }).first().hover();
  await done.click();
  const toast = page.getByRole("status").filter({ hasText: `Done: ${who}` });
  await expect(toast).toBeVisible();
  await expect(due.getByRole("button", { name: label })).toHaveCount(0);
  await toast.getByRole("button", { name: "Undo" }).click();
  await expect(due.getByRole("button", { name: label })).toHaveCount(1);
  await page.reload();
  await expect(due.getByRole("button", { name: label })).toHaveCount(1);
});

test("Import wizard with samples/accounts.csv", async ({ page }) => {
  await page.goto("/import");
  // The page streams in: a file chosen before hydration is not seen, so retry until the wizard reacts.
  await expect(async () => {
    await page.locator('input[type="file"]').setInputFiles(path.resolve("samples/accounts.csv"));
    await expect(page.getByRole("region", { name: "Map columns" })).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 20_000 });
  await page.getByRole("button", { name: "Review", exact: true }).last().click();
  const review = page.getByRole("region", { name: "Review" });
  await expect(review).toBeVisible();
  await review.getByRole("button", { name: /^Import [\d,]+ rows$/ }).click();
  const result = page.getByRole("region", { name: "Result" });
  await expect(result).toBeVisible({ timeout: 30_000 });
  await expect(result.getByText("Inserted")).toBeVisible();
});

test("Briefs print view", async ({ page }) => {
  await page.goto("/briefs");
  await expect(page.getByRole("heading", { level: 1, name: "Briefs" })).toBeVisible();
  await page.locator('main a[href^="/briefs/"]').filter({ hasText: /accounts/ }).first().click();
  await expect(page).toHaveURL(/\/briefs\/[0-9a-f-]{36}/);
  await expect(page.getByRole("button", { name: "Export PDF" })).toBeVisible();
  await page.emulateMedia({ media: "print" });
  // Print: app chrome and actions are hidden, the brief remains.
  await expect(page.getByRole("button", { name: "Export PDF" })).toBeHidden();
  await expect(page.locator("header").filter({ hasText: "GTMx" }).first()).toBeHidden();
  await expect(page.locator("main")).toBeVisible();
  await page.emulateMedia({ media: "screen" });
});

test("Request link: teammate submits, request appears on Team", async ({ page, baseURL }) => {
  const { items } = (await (await page.request.get("/api/team")).json()) as {
    items: { id: string; name: string; isMe: boolean; requestLinkToken: string | null }[];
  };
  const mate = items.find((m) => !m.isMe)!;
  let token = mate.requestLinkToken;
  if (!token) {
    const r = await page.request.post(`/api/team/${mate.id}/rotate-link`, { headers: { origin: baseURL! } });
    token = ((await r.json()) as { requestLinkToken: string }).requestLinkToken;
  }
  const what = `Intro to the finance lead ${Date.now().toString(36)}`;
  await page.goto(`/r/${token}`);
  await page.getByRole("textbox", { name: "Account" }).fill("Testikylä Oy");
  await page.getByRole("textbox", { name: "What do you need" }).fill(what);
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByRole("status")).toContainText("Thank you");

  await page.goto("/team");
  await expect(page.getByText(what)).toBeVisible();
});

test("Settings page", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  for (const name of ["Profile", "Microsoft 365", "AI", "Data", "Security"]) {
    await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Save profile" })).toBeVisible();
});

test("Business drivers: preset on the Accounts strip, add a driver, filter the ledger", async ({ page, isMobile }) => {
  await page.goto("/accounts");
  const strip = page.getByRole("region", { name: "What's driving decisions" });
  await expect(strip).toBeVisible();
  await expect(strip.getByRole("link").first()).toBeVisible();
  await strip.getByRole("link").first().click();
  await expect(page).toHaveURL(/driver=/);

  await page.goto("/settings/drivers");
  await expect(page.getByRole("heading", { level: 1, name: "Drivers" })).toBeVisible();
  await expect(page.getByText("EU e-invoicing mandates")).toBeVisible();
  const name = `Test fair ${isMobile ? "phone" : "desktop"} ${Date.now()}`;
  await page.getByRole("button", { name: /New driver/ }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Category").selectOption("event");
  await page.getByLabel(/^Date/).fill("2027-03-10");
  await page.getByRole("button", { name: /^Save/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  const api = (await (await page.request.get("/api/drivers")).json()) as { items: { id: string; name: string }[] };
  const mine = api.items.find((d) => d.name === name)!;
  expect(mine).toBeTruthy();
  // Applies to every account (empty scope), so it shows on the strip; then clean up.
  await page.goto(`/accounts?driver=${mine.id}`);
  await expect(page.getByRole("button", { name: new RegExp(`Driver ${name}, remove filter`) })).toBeVisible();
  expect((await page.request.delete(`/api/drivers/${mine.id}`)).ok()).toBe(true);
});

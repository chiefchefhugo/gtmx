import { expect, test } from "@playwright/test";

test("welcome: first run, skip, land on Today with the demo strip", async ({ page }) => {
  // Sign-in is off in e2e, so reset the flag and open the tour directly.
  await page.request.post("/api/onboarding", { data: { action: "welcome_reset" } });
  await page.request.post("/api/onboarding", { data: { action: "demo_restore" } });
  await page.goto("/welcome");
  await expect(page.getByRole("button", { name: "Skip" }).first()).toBeVisible();
  await page.getByRole("button", { name: "Skip" }).first().click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/Good (morning|afternoon|evening)/);
  await expect(page.getByRole("region", { name: "Demo workspace" })).toContainText("Demo workspace");
  const res = await page.request.get("/api/onboarding");
  expect((await res.json()).welcome.done).toBe(true);
});

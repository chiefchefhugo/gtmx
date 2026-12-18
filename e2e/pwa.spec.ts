import { expect, test } from "@playwright/test";

/** Installable app: manifest, icons, service worker, offline Today (read-only) and offline page. */

test("manifest and icons", async ({ page, request }) => {
  const res = await request.get("/manifest.webmanifest");
  expect(res.ok()).toBe(true);
  const m = await res.json();
  expect(m.display).toBe("standalone");
  expect(m.theme_color).toBe("#ffffff");
  const sizes = m.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes}:${i.purpose}`);
  expect(sizes).toEqual(expect.arrayContaining(["192x192:any", "512x512:any", "192x192:maskable", "512x512:maskable"]));
  for (const i of m.icons) expect((await request.get(i.src)).ok(), i.src).toBe(true);
  expect((await request.get("/apple-touch-icon.png")).headers()["content-type"]).toContain("image/png");

  await page.goto("/");
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute("href", /apple-touch-icon\.png/);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#ffffff");
  await expect(page.locator('meta[name="mobile-web-app-capable"], meta[name="apple-mobile-web-app-capable"]').first()).toHaveAttribute("content", "yes");
});

test("offline: Today read-only copy, other screens get the offline page, API never cached", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // A controlled load stores the Today copy.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Follow-ups" })).toBeVisible();
  await expect.poll(() => page.evaluate(async () => !!(await caches.match("/", { cacheName: "gtmx-pages" })))).toBe(true);
  const cached = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname)))).flat());
  expect(cached.filter((p) => p.startsWith("/api/") || p === "/signin" || p.startsWith("/r/"))).toEqual([]);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Follow-ups" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "You’re offline" })).toBeVisible();
  // Read-only: actions are disabled.
  const pe = await page.evaluate(() => {
    const b = document.querySelector<HTMLElement>("#content button");
    return b ? getComputedStyle(b).pointerEvents : "none";
  });
  expect(pe).toBe("none");

  await page.goto("/accounts").catch(() => null);
  await expect(page.getByRole("heading", { name: "You're offline." })).toBeVisible();
  await context.setOffline(false);
});

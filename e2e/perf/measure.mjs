// Performance probe for GTMx (quality stream). Run against a production server:
//   pnpm build && GTMX_AUTH=off pnpm start -p 3203 &   then   node e2e/perf/measure.mjs [baseUrl]
// Prints JSON: cold-load metrics per route (median of 3), JS bytes per route, tab-switch and Cmd+K latency.
import { chromium } from "@playwright/test";

const BASE = process.argv[2] ?? process.env.PERF_BASE_URL ?? "http://localhost:3203";
const ROUTES = ["/", "/accounts", "/drafts", "/team", "/pipeline", "/briefs", "/import", "/settings"];
const RUNS = 3;

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

// Collected in the page: LCP via PerformanceObserver, paint and navigation timing.
const VITALS = () => {
  window.__lcp = 0;
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) window.__lcp = e.startTime;
  }).observe({ type: "largest-contentful-paint", buffered: true });
  window.__cls = 0;
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
  }).observe({ type: "layout-shift", buffered: true });
};

async function coldLoad(browser, route, viewport, cpu = 1) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  await page.addInitScript(VITALS);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  if (cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
  const sizes = new Map();
  cdp.on("Network.responseReceived", (e) => sizes.set(e.requestId, { url: e.response.url, type: e.type }));
  let js = 0;
  let jsCount = 0;
  let css = 0;
  let total = 0;
  cdp.on("Network.loadingFinished", (e) => {
    const r = sizes.get(e.requestId);
    if (!r) return;
    total += e.encodedDataLength;
    if (r.type === "Script") {
      js += e.encodedDataLength;
      jsCount += 1;
    } else if (r.type === "Stylesheet") css += e.encodedDataLength;
  });
  await page.goto(BASE + route, { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  const m = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0];
    const fcp = performance.getEntriesByName("first-contentful-paint")[0];
    return {
      ttfb: Math.round(nav.responseStart),
      fcp: Math.round(fcp?.startTime ?? 0),
      lcp: Math.round(window.__lcp),
      dcl: Math.round(nav.domContentLoadedEventEnd),
      load: Math.round(nav.loadEventEnd),
      cls: Number(window.__cls.toFixed(3)),
    };
  });
  await ctx.close();
  return { ...m, jsKB: +(js / 1024).toFixed(1), jsCount, cssKB: +(css / 1024).toFixed(1), totalKB: +(total / 1024).toFixed(1) };
}

// Click a main-nav tab and time: (a) feedback = first frame after the click with any visible change
// (tab underline, skeleton); (b) screen = the new screen's real content painted (a <main> that is not
// a skeleton, aria-busy, and differs from the one we left).
async function tabSwitch(page, label) {
  return page.evaluate(async (label) => {
    const link = [...document.querySelectorAll('nav[aria-label="Main"] a')].find(
      (a) => a.offsetParent !== null && a.textContent.includes(label),
    );
    const realMain = () => [...document.querySelectorAll("main")].find((m) => m.offsetParent !== null && !m.hasAttribute("aria-busy"));
    const before = realMain()?.textContent ?? "";
    const t0 = performance.now();
    let feedback = -1;
    let screen = -1;
    const mo = new MutationObserver(() => {
      if (feedback < 0) {
        feedback = 0;
        requestAnimationFrame(() => (feedback = performance.now() - t0));
      }
    });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    link.click();
    await new Promise((resolve) => {
      const tick = () => {
        const m = realMain();
        if (m && m.textContent !== before && screen < 0) screen = performance.now() - t0;
        if (screen >= 0 || performance.now() - t0 > 10000) return resolve();
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    mo.disconnect();
    return { feedback: Math.round(feedback), screen: Math.round(screen) };
  }, label);
}

async function frameRateDuringSlide(page) {
  // Average fps over the 220ms page-enter animation of a client navigation.
  return page.evaluate(async () => {
    const link = [...document.querySelectorAll('nav[aria-label="Main"] a')].find((a) => a.offsetParent !== null && a.textContent.includes("Drafts"));
    const frames = [];
    let last = performance.now();
    let running = true;
    const loop = (t) => {
      frames.push(t - last);
      last = t;
      if (running) requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    link.click();
    await new Promise((r) => setTimeout(r, 1200));
    running = false;
    const long = frames.filter((f) => f > 34).length;
    const worst = Math.max(...frames);
    return { frames: frames.length, longFrames: long, worstFrameMs: Math.round(worst) };
  });
}

async function paletteLatency(page) {
  const t = await page.evaluate(async () => {
    const t0 = performance.now();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true }));
    await new Promise((resolve) => {
      const tick = () => (document.querySelector('[role="dialog"][aria-label="Command palette"]') ? resolve() : requestAnimationFrame(tick));
      tick();
    });
    await new Promise((r) => requestAnimationFrame(() => r()));
    return Math.round(performance.now() - t0);
  });
  const t1 = Date.now();
  await page.keyboard.type("oy");
  await page.locator('[role="option"]').first().waitFor();
  await page.waitForFunction(() => !document.querySelector('[role="listbox"]')?.textContent?.includes("Searching"));
  const results = Date.now() - t1;
  await page.keyboard.press("Escape");
  return { openMs: t, typeToResultsMs: results };
}

const browser = await chromium.launch();
const out = { base: BASE, at: new Date().toISOString(), cold: {}, tabSwitch: {}, palette: [], slide: null };

// Warm the server (first request compiles nothing in prod, but opens the DB).
{
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  for (const r of ROUTES) await p.goto(BASE + r, { waitUntil: "load" });
  await ctx.close();
}

for (const r of ROUTES) {
  const runs = [];
  for (let i = 0; i < RUNS; i++) runs.push(await coldLoad(browser, r, { width: 1440, height: 900 }));
  const keys = Object.keys(runs[0]);
  out.cold[r] = Object.fromEntries(keys.map((k) => [k, median(runs.map((x) => x[k]))]));
}
{
  const runs = [];
  for (let i = 0; i < RUNS; i++) runs.push(await coldLoad(browser, "/", { width: 390, height: 844 }));
  out.cold["/ (390px)"] = Object.fromEntries(Object.keys(runs[0]).map((k) => [k, median(runs.map((x) => x[k]))]));
}
for (const r of ["/", "/accounts"]) {
  const runs = [];
  for (let i = 0; i < RUNS; i++) runs.push(await coldLoad(browser, r, { width: 390, height: 844 }, 4));
  out.cold[`${r} (390px, 4x CPU)`] = Object.fromEntries(Object.keys(runs[0]).map((k) => [k, median(runs.map((x) => x[k]))]));
}

{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  const seq = ["Accounts", "Drafts", "Pipeline", "Today", "Accounts", "Today", "Drafts", "Today"];
  const samples = {};
  for (const label of seq) {
    const r = await tabSwitch(page, label);
    (samples[label] ??= []).push(r);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(400);
  }
  for (const [k, v] of Object.entries(samples)) {
    out.tabSwitch[k] = { feedback: median(v.map((x) => x.feedback)), screen: median(v.map((x) => x.screen)) };
  }
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  out.slide = await frameRateDuringSlide(page);
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  for (let i = 0; i < 3; i++) {
    out.palette.push(await paletteLatency(page));
    await page.waitForTimeout(200);
  }
  await ctx.close();
}

{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const samples = {};
  for (const label of ["Accounts", "Today", "Drafts", "Today", "Accounts", "Today"]) {
    const r = await tabSwitch(page, label);
    (samples[label] ??= []).push(r);
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(500);
  }
  out.tabSwitchPhone4x = Object.fromEntries(
    Object.entries(samples).map(([k, v]) => [k, { feedback: median(v.map((x) => x.feedback)), screen: median(v.map((x) => x.screen)) }]),
  );
  out.slidePhone4x = await frameRateDuringSlide(page);
  await ctx.close();
}

await browser.close();
console.log(JSON.stringify(out, null, 2));

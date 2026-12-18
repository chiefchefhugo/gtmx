// Regenerates public/addin/icons/icon-{16,25,32,48,64,80,128}.png from src/app/icon.svg (needs playwright's Chromium).
import { chromium } from "playwright";
import { readFileSync, mkdirSync } from "node:fs";
const svg = readFileSync(new URL("../src/app/icon.svg", import.meta.url));
const out = new URL("../public/addin/icons/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const b = await chromium.launch();
for (const s of [16, 25, 32, 48, 64, 80, 128]) {
  const p = await b.newPage({ viewport: { width: s, height: s } });
  await p.setContent(`<body style="margin:0"><img style="width:${s}px;height:${s}px;display:block" src="data:image/svg+xml;base64,${svg.toString("base64")}"></body>`);
  await p.screenshot({ path: `${out}icon-${s}.png` });
}
await b.close();

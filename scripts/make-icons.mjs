// Renders the PWA icons from src/app/icon.svg with the real Inter Tight (quality stream).
//   node scripts/make-icons.mjs
// Writes public/icon-192.png, icon-512.png, maskable-512.png, maskable-192.png and
// public/apple-touch-icon.png (180, opaque white: iOS fills transparency with black).
import { chromium } from "@playwright/test";
import { readFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const font = readFileSync(path.join(root, "node_modules/@fontsource-variable/inter-tight/files/inter-tight-latin-wght-normal.woff2")).toString("base64");
const svg = readFileSync(path.join(root, "src/app/icon.svg"), "utf8");

// Maskable: everything inside the central 80% safe circle. Mark and wordmark scaled to 70%.
const inner = svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "").replace(/<rect width="512" height="512" fill="#fff"\/>/, "");
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#fff"/><g transform="translate(256 256) scale(0.66) translate(-256 -256)">${inner}</g></svg>`;

const page = (body, size) => `<!doctype html><html><head><style>
@font-face { font-family: "Inter Tight"; src: url(data:font/woff2;base64,${font}) format("woff2"); font-weight: 100 900; }
html, body { margin: 0; background: #fff; }
svg { display: block; width: ${size}px; height: ${size}px; }
</style></head><body>${body}</body></html>`;

const out = [
  ["public/icon-192.png", svg, 192],
  ["public/icon-512.png", svg, 512],
  ["public/icon-maskable-192.png", maskable, 192],
  ["public/icon-maskable-512.png", maskable, 512],
  ["public/apple-touch-icon.png", maskable, 180],
];

mkdirSync(path.join(root, "public"), { recursive: true });
const browser = await chromium.launch();
for (const [file, src, size] of out) {
  const p = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await p.setContent(page(src, size));
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: path.join(root, file), omitBackground: false, clip: { x: 0, y: 0, width: size, height: size } });
  await p.close();
  console.log("wrote", file);
}
await browser.close();

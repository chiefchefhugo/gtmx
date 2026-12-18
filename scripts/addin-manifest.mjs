// Fills outlook-addin/manifest.template.xml for one host: node scripts/addin-manifest.mjs https://gtmx.example.com [out.xml]
// Without an argument it uses GTMX_PUBLIC_URL. Writes outlook-addin/manifest.xml by default.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

export function fillManifest(template, host) {
  const u = new URL(host);
  if (u.protocol !== "https:") throw new Error("Outlook only loads add-ins over HTTPS (not " + u.protocol + "). Use your HTTPS GTMx address.");
  const origin = u.origin;
  // Stable per host so re-running does not create a "different" add-in; GUID-shaped from a hash.
  const h = createHash("sha256").update("gtmx-outlook-addin:" + origin).digest("hex");
  const id = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
  return template.replaceAll("__HOST__", origin).replaceAll("__ADDIN_ID__", id);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const host = process.argv[2] ?? process.env.GTMX_PUBLIC_URL;
  if (!host) {
    console.error("Usage: node scripts/addin-manifest.mjs https://your-gtmx-host [out.xml]");
    process.exit(1);
  }
  const tpl = readFileSync(new URL("../outlook-addin/manifest.template.xml", import.meta.url), "utf8");
  const out = process.argv[3] ?? new URL("../outlook-addin/manifest.xml", import.meta.url).pathname;
  writeFileSync(out, fillManifest(tpl, host));
  console.log("Wrote", out);
}

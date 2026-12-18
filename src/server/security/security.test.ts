import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { decrypt, deriveKey, encrypt, masterKey, resetKeyCache } from "./crypto";
import { hashPassphrase, passphraseProblem, verifyPassphrase } from "./passphrase";
import { escapeCsvCell, toCsv } from "./csv";
import { rateLimit, resetRateLimit } from "./rate-limit";

const KEY = "11".repeat(32);
const tmp = mkdtempSync(path.join(tmpdir(), "gtmx-key-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe("crypto", () => {
  beforeEach(() => {
    process.env.GTMX_ENCRYPTION_KEY = KEY;
    resetKeyCache();
  });

  it("round-trips AES-256-GCM and uses a fresh IV each time", () => {
    const a = encrypt("refresh-token-xyz");
    const b = encrypt("refresh-token-xyz");
    expect(a).not.toBe(b);
    expect(a.startsWith("v1.")).toBe(true);
    expect(a).not.toContain("refresh-token-xyz");
    expect(decrypt(a)).toBe("refresh-token-xyz");
  });

  it("rejects tampering, a wrong key and a wrong AAD", () => {
    const c = encrypt("secret", undefined, "microsoft");
    const parts = c.split(".");
    const flipped = Buffer.from(parts[3], "base64url");
    flipped[0] ^= 1;
    expect(() => decrypt([...parts.slice(0, 3), flipped.toString("base64url")].join("."), undefined, "microsoft")).toThrow();
    expect(() => decrypt(c, deriveKey("session"), "microsoft")).toThrow();
    expect(() => decrypt(c, undefined, "other")).toThrow();
  });

  it("derives distinct purpose keys", () => {
    expect(deriveKey("tokens").equals(deriveKey("session"))).toBe(false);
  });

  it("generates a 0600 key file when no env key is set, and reuses it", () => {
    delete process.env.GTMX_ENCRYPTION_KEY;
    process.env.GTMX_KEY_FILE = path.join(tmp, "sub", "gtmx.key");
    resetKeyCache();
    const k1 = masterKey();
    resetKeyCache();
    const k2 = masterKey();
    expect(k1.equals(k2)).toBe(true);
    expect(readFileSync(process.env.GTMX_KEY_FILE, "utf8").trim()).toHaveLength(64);
    if (process.platform !== "win32") expect(statSync(process.env.GTMX_KEY_FILE).mode & 0o777).toBe(0o600);
    delete process.env.GTMX_KEY_FILE;
  });

  it("rejects malformed env keys", () => {
    process.env.GTMX_ENCRYPTION_KEY = "too-short";
    resetKeyCache();
    expect(() => masterKey()).toThrow(/32 bytes/);
  });
});

describe("passphrase", () => {
  const fast = { N: 1024, r: 8, p: 1 };
  it("hashes with scrypt and verifies", async () => {
    const h = await hashPassphrase("correct horse battery", fast);
    expect(h.startsWith("scrypt$1024$8$1$")).toBe(true);
    expect(await verifyPassphrase("correct horse battery", h)).toBe(true);
    expect(await verifyPassphrase("wrong horse battery", h)).toBe(false);
    expect(await verifyPassphrase("x", "garbage")).toBe(false);
  });
  it("enforces a minimum length", () => {
    expect(passphraseProblem("short")).toMatch(/12/);
    expect(passphraseProblem("a long enough phrase")).toBeNull();
  });
});

describe("csv formula injection", () => {
  it("neutralises formula starters but keeps numbers", () => {
    expect(escapeCsvCell("=HYPERLINK(\"http://x\")")).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(escapeCsvCell("+358 40 123")).toBe("'+358 40 123");
    expect(escapeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(escapeCsvCell("\tcmd")).toBe("'\tcmd");
    expect(escapeCsvCell(-12.5)).toBe("-12.5");
    expect(escapeCsvCell("-3")).toBe("-3");
    expect(escapeCsvCell("Oy Ab, Helsinki")).toBe('"Oy Ab, Helsinki"');
    expect(escapeCsvCell(null)).toBe("");
  });
  it("builds a CSV with a header row", () => {
    expect(toCsv([{ a: 1, b: "=1+1" }])).toBe("a,b\r\n1,'=1+1\r\n");
  });
});

describe("rate limit", () => {
  it("allows up to the limit per window", () => {
    resetRateLimit();
    const t = 1_000_000;
    for (let i = 0; i < 3; i++) expect(rateLimit("k", 3, 1000, t).ok).toBe(true);
    const r = rateLimit("k", 3, 1000, t + 10);
    expect(r.ok).toBe(false);
    expect(r.retryAfterSec).toBe(1);
    expect(rateLimit("k", 3, 1000, t + 1001).ok).toBe(true);
  });
});

/**
 * Encryption at rest and key management (m365 stream).
 *
 * One 32-byte master key per installation:
 *   - GTMX_ENCRYPTION_KEY (64 hex chars or base64 of 32 bytes), or
 *   - GTMX_SECRET: any long random string (20+ characters, e.g. from a password manager), stretched to
 *     32 bytes with HKDF-SHA256. This is the one secret a hosted deploy (Vercel) needs, or
 *   - a generated key file `.data/gtmx.key` (mode 0600), created on first use (local installs only:
 *     a hosted deploy has no writable disk and refuses to start without one of the two above).
 * Purpose keys (token encryption, session signing, OAuth state) are derived from it with HKDF,
 * so a leak of one derived key never exposes another.
 *
 * Ciphertext format: `v1.<iv>.<tag>.<ciphertext>` (base64url, AES-256-GCM, 96-bit random IV).
 */
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isHosted, SECRET_MIN } from "../deploy/env";

export type KeyPurpose = "tokens" | "session" | "oauth-state";

const KEY_BYTES = 32;

function parseKey(raw: string): Buffer {
  const s = raw.trim();
  const buf = /^[0-9a-f]{64}$/i.test(s) ? Buffer.from(s, "hex") : Buffer.from(s, "base64");
  if (buf.length !== KEY_BYTES) throw new Error("GTMX_ENCRYPTION_KEY must be 32 bytes (64 hex characters or base64).");
  return buf;
}

/** GTMX_SECRET (any long random string) stretched to a 32-byte key. */
export function keyFromSecret(secret: string): Buffer {
  const s = secret.trim();
  if (s.length < SECRET_MIN) throw new Error(`GTMX_SECRET must be at least ${SECRET_MIN} characters (a long random string from a password manager).`);
  return Buffer.from(hkdfSync("sha256", Buffer.from(s, "utf8"), Buffer.from("gtmx-secret-salt"), "gtmx:master:v1", KEY_BYTES));
}

/** Path of the generated key file (beside the PGlite data directory). */
export function keyFilePath(): string {
  return path.resolve(/* turbopackIgnore: true */ process.cwd(), process.env.GTMX_KEY_FILE ?? ".data/gtmx.key");
}

/** Reads or creates the key file. `wx` makes concurrent first runs agree on one key. */
function loadOrCreateKeyFile(file: string): Buffer {
  try {
    return parseKey(readFileSync(file, "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  try {
    writeFileSync(file, randomBytes(KEY_BYTES).toString("hex") + "\n", { mode: 0o600, flag: "wx" });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  }
  try {
    chmodSync(file, 0o600);
  } catch {
    /* Windows: permissions are inherited from the user profile. */
  }
  return parseKey(readFileSync(file, "utf8"));
}

const g = globalThis as unknown as { __gtmxMasterKey?: Buffer };

export function masterKey(): Buffer {
  if (!g.__gtmxMasterKey) {
    const env = process.env.GTMX_ENCRYPTION_KEY?.trim();
    const secret = process.env.GTMX_SECRET?.trim();
    if (env) g.__gtmxMasterKey = parseKey(env);
    else if (secret) g.__gtmxMasterKey = keyFromSecret(secret);
    else if (isHosted())
      throw new Error("GTMX_SECRET is not set. Add it in Vercel (Settings, Environment Variables), then redeploy. See docs/DEPLOY.md.");
    else g.__gtmxMasterKey = loadOrCreateKeyFile(keyFilePath());
  }
  return g.__gtmxMasterKey;
}

/** For tests: forget the cached master key. */
export function resetKeyCache(): void {
  delete g.__gtmxMasterKey;
}

export function deriveKey(purpose: KeyPurpose, master: Buffer = masterKey()): Buffer {
  return Buffer.from(hkdfSync("sha256", master, Buffer.alloc(0), `gtmx:${purpose}:v1`, KEY_BYTES));
}

const b64u = (b: Buffer) => b.toString("base64url");

export function encrypt(plaintext: string, key: Buffer = deriveKey("tokens"), aad = ""): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  if (aad) c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(plaintext, "utf8"), c.final()]);
  return ["v1", b64u(iv), b64u(c.getAuthTag()), b64u(ct)].join(".");
}

/** Throws on tampering or a wrong key. */
export function decrypt(payload: string, key: Buffer = deriveKey("tokens"), aad = ""): string {
  const [v, iv, tag, ct] = payload.split(".");
  if (v !== "v1" || !iv || !tag || ct === undefined) throw new Error("Unrecognised ciphertext");
  const d = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  if (aad) d.setAAD(Buffer.from(aad));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
}

export function hmac(key: Buffer, data: string): string {
  return createHmac("sha256", key).update(data).digest("base64url");
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** Passphrase hashing with scrypt (node:crypto, no dependencies). Format: scrypt$N$r$p$salt$hash. */
import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";

const scrypt = (pw: string, salt: Buffer, len: number, opts: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) => scryptCb(pw, salt, len, opts, (err, key) => (err ? reject(err) : resolve(key))));

export const PASSPHRASE_MIN = 12;
export const PASSPHRASE_MAX = 256;

const DEFAULT = { N: 2 ** 15, r: 8, p: 1 };

export function passphraseProblem(pw: string): string | null {
  if (pw.length < PASSPHRASE_MIN) return `Use at least ${PASSPHRASE_MIN} characters. A short sentence works well.`;
  if (pw.length > PASSPHRASE_MAX) return `Use at most ${PASSPHRASE_MAX} characters.`;
  return null;
}

export async function hashPassphrase(pw: string, params = DEFAULT): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw.normalize("NFKC"), salt, 32, { ...params, maxmem: 128 * params.N * params.r * 2 });
  return ["scrypt", params.N, params.r, params.p, salt.toString("base64url"), key.toString("base64url")].join("$");
}

export async function verifyPassphrase(pw: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, salt, hash] = stored.split("$");
  if (alg !== "scrypt" || !salt || !hash) return false;
  const N = Number(n);
  const R = Number(r);
  const expected = Buffer.from(hash, "base64url");
  const key = await scrypt(pw.normalize("NFKC"), Buffer.from(salt, "base64url"), expected.length, {
    N,
    r: R,
    p: Number(p),
    maxmem: 128 * N * R * 2,
  });
  return timingSafeEqual(key, expected);
}

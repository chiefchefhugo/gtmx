import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db } from "../db/create";
import * as S from "../db/schema";
import { checkPassphrase, isSetUp } from "../auth/owner";
import { createSession, countSessions } from "../auth/session";
import { keyFromSecret, masterKey, resetKeyCache } from "../security/crypto";
import { DatabaseNotConnectedError, databaseUrl, hostedConfigProblems, isHosted, migrationUrl } from "./env";
import { ensureOwnerFromEnv } from "./owner-env";

const E = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;

describe("hosted env", () => {
  it("detects Vercel and the local rehearsal flag", () => {
    expect(isHosted(E({ VERCEL: "1" }))).toBe(true);
    expect(isHosted(E({ GTMX_HOSTED: "1" }))).toBe(true);
    expect(isHosted(E({}))).toBe(false);
  });

  it("maps Neon / Vercel variable names; unpooled wins for migrations", () => {
    const neon = E({ DATABASE_URL: "postgres://pooled", DATABASE_URL_UNPOOLED: "postgres://direct" });
    expect(databaseUrl(neon)).toBe("postgres://pooled");
    expect(migrationUrl(neon)).toBe("postgres://direct");
    const legacy = E({ POSTGRES_URL: "postgres://p", POSTGRES_URL_NON_POOLING: "postgres://d" });
    expect(databaseUrl(legacy)).toBe("postgres://p");
    expect(migrationUrl(legacy)).toBe("postgres://d");
    expect(migrationUrl(E({ DATABASE_URL: "postgres://only" }))).toBe("postgres://only");
    expect(databaseUrl(E({ DATABASE_URL: "  " }))).toBeUndefined();
  });

  it("an explicit PGLITE_DIR wins locally, never on a hosted deploy", () => {
    expect(databaseUrl(E({ DATABASE_URL: "postgres://x", PGLITE_DIR: ".data/e2e" }))).toBeUndefined();
    expect(databaseUrl(E({ DATABASE_URL: "postgres://x", PGLITE_DIR: ".data/e2e", VERCEL: "1" }))).toBe("postgres://x");
  });

  it("lists what a hosted deploy is missing in plain words", () => {
    expect(hostedConfigProblems(E({ VERCEL: "1" }))).toHaveLength(2);
    expect(hostedConfigProblems(E({ VERCEL: "1", DATABASE_URL: "postgres://x", GTMX_SECRET: "short" }))[0]).toMatch(/GTMX_SECRET/);
    expect(hostedConfigProblems(E({ VERCEL: "1", DATABASE_URL: "postgres://x", GTMX_SECRET: "x".repeat(20), GTMX_OWNER_PASSPHRASE: "too short" }))[0]).toMatch(
      /12 characters/,
    );
    expect(hostedConfigProblems(E({ VERCEL: "1", DATABASE_URL: "postgres://x", GTMX_SECRET: "x".repeat(20) }))).toEqual([]);
  });
});

describe("master key from env", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
    resetKeyCache();
  });

  it("stretches GTMX_SECRET to a stable 32-byte key and rejects short secrets", () => {
    const a = keyFromSecret("abcdef-ghijkl-mnopqr");
    expect(a).toHaveLength(32);
    expect(keyFromSecret(" abcdef-ghijkl-mnopqr ").equals(a)).toBe(true);
    expect(keyFromSecret("abcdef-ghijkl-mnopqs").equals(a)).toBe(false);
    expect(() => keyFromSecret("short")).toThrow(/20/);
  });

  it("uses GTMX_SECRET, and refuses the key file on a hosted deploy", () => {
    delete process.env.GTMX_ENCRYPTION_KEY;
    process.env.GTMX_SECRET = "abcdef-ghijkl-mnopqr";
    resetKeyCache();
    expect(masterKey().equals(keyFromSecret("abcdef-ghijkl-mnopqr"))).toBe(true);
    delete process.env.GTMX_SECRET;
    process.env.GTMX_HOSTED = "1";
    resetKeyCache();
    expect(() => masterKey()).toThrow(/GTMX_SECRET is not set/);
  });

  it("never falls back to PGlite on a hosted deploy", async () => {
    process.env.GTMX_HOSTED = "1";
    delete process.env.DATABASE_URL;
    await expect(createDb()).rejects.toBeInstanceOf(DatabaseNotConnectedError);
  });
});

describe("owner passphrase from env", () => {
  let db: Db;
  beforeAll(async () => {
    process.env.GTMX_ENCRYPTION_KEY = "44".repeat(32);
    resetKeyCache();
    db = await createDb({ pgliteDir: "memory" });
  });
  afterAll(async () => {
    await db.$close?.();
  });

  it("does nothing without the variable and rejects a short one", async () => {
    expect((await ensureOwnerFromEnv(db, E({}))).result).toBe("missing");
    expect((await ensureOwnerFromEnv(db, E({ GTMX_OWNER_PASSPHRASE: "short" }))).result).toBe("invalid");
    expect(await isSetUp(db)).toBe(false);
  });

  it("sets it once; later values are ignored unless the reset flag is on", async () => {
    expect((await ensureOwnerFromEnv(db, E({ GTMX_OWNER_PASSPHRASE: "first sentence here" }))).result).toBe("set");
    expect(await checkPassphrase(db, "first sentence here")).toBe(true);
    expect((await ensureOwnerFromEnv(db, E({ GTMX_OWNER_PASSPHRASE: "a different sentence" }))).result).toBe("kept");
    expect(await checkPassphrase(db, "first sentence here")).toBe(true);

    await createSession(db, { method: "passphrase" });
    expect(await countSessions(db)).toBe(1);
    const r = await ensureOwnerFromEnv(db, E({ GTMX_OWNER_PASSPHRASE: "a different sentence", GTMX_OWNER_PASSPHRASE_RESET: "1" }));
    expect(r.result).toBe("reset");
    expect(await checkPassphrase(db, "a different sentence")).toBe(true);
    expect(await countSessions(db)).toBe(0);
    // Same value again with the flag still on: no further reset.
    expect((await ensureOwnerFromEnv(db, E({ GTMX_OWNER_PASSPHRASE: "a different sentence", GTMX_OWNER_PASSPHRASE_RESET: "1" }))).result).toBe("kept");
    expect((await db.select().from(S.authOwner)).length).toBe(1);
  });
});

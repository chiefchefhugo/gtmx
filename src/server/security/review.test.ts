/**
 * review stream (pre-launch review, 2026-12-18): one regression test per real finding.
 * See docs/REVIEW-2026-12-18.md for the findings table.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { authEnabled } from "../auth/config";
import { safeNext } from "../auth/routes";

const SRC = path.resolve(import.meta.dirname, "../..");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.ts$/.test(name)) out.push(p);
  }
  return out;
}

describe("R-1 server functions check the session themselves", () => {
  // Next.js: Server Functions are reachable by a direct POST to ANY page, including public ones (/signin, /r/x),
  // so the access gate does not protect them. Every exported function of a "use server" file must check.
  const files = walk(SRC).filter((f) => /^\s*["']use server["']/m.test(readFileSync(f, "utf8").split("\n").slice(0, 3).join("\n")));

  it("finds the server function files", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    it(`every export in ${path.relative(SRC, file)} calls requireSession() first`, () => {
      const src = readFileSync(file, "utf8");
      const fns = [...src.matchAll(/^export async function (\w+)\(.*\{\n\s*([^\n]*)/gm)];
      expect(fns.length).toBeGreaterThan(0);
      for (const [, name, firstLine] of fns) {
        expect(firstLine, `${name} must start with await requireSession()`).toMatch(/^await requireSession\(\);/);
      }
    });
  }
});

describe("R-2 sign-in next parameter is never an open redirect", () => {
  it.each([
    "/\t/evil.example",
    "/\n/evil.example",
    "/\r\n/evil.example",
    "/\t\\evil.example",
    "\t//evil.example",
    "/%2F/evil.example".replace("%2F", "/"),
    "/ok\\..\\\\evil.example",
    "javascript:alert(1)",
    "/\u0000/evil.example",
  ])("refuses %j", (next) => {
    expect(safeNext(next)).toBe("/");
  });

  it("keeps ordinary in-app paths", () => {
    expect(safeNext("/accounts?q=nordic&sort=fit")).toBe("/accounts?q=nordic&sort=fit");
    expect(safeNext("/accounts/3f0e8c3e-2c9b-4c1a-9a53-1f2a3b4c5d6e#notes")).toBe("/accounts/3f0e8c3e-2c9b-4c1a-9a53-1f2a3b4c5d6e#notes");
    expect(safeNext("/oauth/authorize?client_id=x&redirect_uri=https%3A%2F%2Fclaude.ai%2Fapi%2Fmcp%2Fauth_callback")).toBe(
      "/oauth/authorize?client_id=x&redirect_uri=https%3A%2F%2Fclaude.ai%2Fapi%2Fmcp%2Fauth_callback",
    );
  });
});

describe("R-3 a hosted deploy can never turn sign-in off", () => {
  it("ignores GTMX_AUTH=off on Vercel or GTMX_HOSTED=1", () => {
    expect(authEnabled({ VERCEL: "1", NODE_ENV: "production", GTMX_AUTH: "off" } as unknown as NodeJS.ProcessEnv)).toBe(true);
    expect(authEnabled({ GTMX_HOSTED: "1", NODE_ENV: "production", GTMX_AUTH: "false" } as unknown as NodeJS.ProcessEnv)).toBe(true);
    // Local installs keep the switch.
    expect(authEnabled({ NODE_ENV: "production", GTMX_AUTH: "off" } as unknown as NodeJS.ProcessEnv)).toBe(false);
  });
});

describe("R-4 the week, the streak and Today follow London days, not UTC days", async () => {
  const { streakOf, weekStart } = await import("../queries/weekly");
  const { dayIn, startOfDayIn } = await import("../lib/day");

  it("names the local day of an instant", () => {
    expect(dayIn(new Date("2026-07-14T23:30:00Z"), "Europe/London")).toBe("2026-07-15"); // 00:30 BST
    expect(dayIn(new Date("2026-12-18T23:30:00Z"), "Europe/London")).toBe("2026-12-18"); // GMT
    expect(dayIn(new Date("2026-12-18T22:30:00Z"), "Europe/Helsinki")).toBe("2026-12-19");
  });

  it("finds local midnight across the clock change", () => {
    expect(startOfDayIn(new Date("2026-07-15T10:00:00Z"), "Europe/London").toISOString()).toBe("2026-07-14T23:00:00.000Z");
    expect(startOfDayIn(new Date("2026-12-18T10:00:00Z"), "Europe/London").toISOString()).toBe("2026-12-18T00:00:00.000Z");
    expect(startOfDayIn(new Date("2026-03-29T12:00:00Z"), "Europe/London").toISOString()).toBe("2026-03-29T00:00:00.000Z");
  });

  it("starts the week at Monday 00:00 London", () => {
    // Monday 20 July 2026, 00:30 BST is still Sunday in UTC.
    expect(weekStart(new Date("2026-07-19T23:30:00Z")).toISOString()).toBe("2026-07-19T23:00:00.000Z");
  });

  it("counts a 00:30 BST touch for the London day it happened on", () => {
    // Wednesday 15 July 2026 at 00:30 London is 23:30 UTC on the 14th. Now is Wednesday afternoon.
    const now = new Date("2026-07-15T14:00:00Z");
    expect(streakOf(new Set(["2026-07-15", "2026-07-14"]), now)).toBe(2);
    expect(streakOf(new Set(["2026-07-15"]), new Date("2026-07-14T23:30:00Z"))).toBe(1);
  });
});

describe("R-5 two mail syncs at once never fail on the same message", () => {
  it("logs it once and reports the other as a duplicate", async () => {
    const { createDb } = await import("../db/create");
    const S = await import("../db/schema");
    const { ingestMessage } = await import("../mail/ingest");
    const db = await createDb({ pgliteDir: "memory" });
    try {
      await db.insert(S.accounts).values({ name: "Race Oy", nameKey: "race", domains: ["race.example"] });
      const m = {
        id: "r1",
        internetMessageId: "<race-1@test.example>",
        conversationId: "race-thread",
        from: { address: "me@gtmx.example" },
        toRecipients: [{ name: "Riku Race", address: "riku@race.example" }],
        ccRecipients: [],
        sentDateTime: "2026-12-01T09:00:00Z",
        subject: "Hello",
        uniqueBody: "Hello",
        bodyPreview: "Hello",
      };
      const me = { email: "me@gtmx.example", tenantDomains: ["gtmx.example"] };
      const out = await Promise.all([ingestMessage(db, m, me), ingestMessage(db, m, me)]);
      expect(out.map((o) => o.status).sort()).toEqual(["duplicate", "logged"]);
      expect(await db.select().from(S.interactions)).toHaveLength(1);
    } finally {
      await db.$close?.();
    }
  });
});

describe("R-6 business-day maths stays exact after the speed-up", async () => {
  const { businessDaysBetween } = await import("../scoring/next");
  // The old day-by-day loop, kept here as the reference.
  const slow = (from: Date, to: Date) => {
    if (to <= from) return 0;
    let n = 0;
    const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
    const end = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
    while (d.getTime() < end) {
      d.setUTCDate(d.getUTCDate() + 1);
      const wd = d.getUTCDay();
      if (wd !== 0 && wd !== 6) n++;
    }
    return n;
  };
  it("matches the reference for every start weekday and span up to three years", () => {
    const base = Date.UTC(2026, 11, 14, 15, 30); // Monday afternoon
    for (let s = 0; s < 7; s++) {
      for (let span = 0; span < 1100; span += span < 30 ? 1 : 17) {
        const from = new Date(base + s * 86_400_000);
        const to = new Date(from.getTime() + span * 86_400_000 + 3_600_000);
        expect(businessDaysBetween(from, to)).toBe(slow(from, to));
      }
    }
  });
});

describe("R-7 unhandled API errors never write personal data or link tokens to the logs", () => {
  it("drops query parameters and request-link tokens", async () => {
    const { vi } = await import("vitest");
    const { DrizzleQueryError } = await import("drizzle-orm");
    const { route } = await import("../http");
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const cause = Object.assign(new Error("duplicate key value violates unique constraint"), { code: "23505", detail: "Key (email)=(pirkko.secret@example.test) already exists." });
      const h = route(async () => {
        throw new DrizzleQueryError('insert into "contacts" ("email") values ($1)', ["pirkko.secret@example.test"], cause);
      });
      const res = await h(new Request("http://localhost/api/requests/abcdefghijklmnopqrstuvwxyz0123456789"), {});
      expect(res.status).toBe(500);
      const logged = spy.mock.calls.flat().map((x) => (x instanceof Error ? `${x.message} ${x.stack} ${JSON.stringify(x)}` : typeof x === "string" ? x : JSON.stringify(x))).join(" ");
      expect(logged).not.toContain("pirkko.secret");
      expect(logged).not.toContain("abcdefghijklmnopqrstuvwxyz0123456789");
      expect(logged).toContain("23505");
      expect(logged).toMatch(/insert into .{0,3}contacts/);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("R-8 a double tap on Mark as sent logs one touch", () => {
  it("the second concurrent call gets 409 and nothing is logged twice", async () => {
    const { createDb } = await import("../db/create");
    const S = await import("../db/schema");
    const { markSent } = await import("../drafting/sent");
    const db = await createDb({ pgliteDir: "memory" });
    try {
      const [a] = await db.insert(S.accounts).values({ name: "Tap Oy", nameKey: "tap" }).returning();
      const [c] = await db.insert(S.contacts).values({ accountId: a.id, fullName: "Tia Tap", email: "tia@tap.example" }).returning();
      const [d] = await db.insert(S.drafts).values({ accountId: a.id, contactId: c.id, subject: "Hello", text: "Hello Tia, one short note." }).returning();
      const out = await Promise.allSettled([markSent(db, d.id), markSent(db, d.id)]);
      expect(out.filter((o) => o.status === "fulfilled")).toHaveLength(1);
      const rejected = out.find((o) => o.status === "rejected") as PromiseRejectedResult;
      expect(rejected.reason).toMatchObject({ status: 409 });
      expect(await db.select().from(S.interactions)).toHaveLength(1);
      expect(await db.select().from(S.accountMemory)).toHaveLength(1);
    } finally {
      await db.$close?.();
    }
  });
});

describe("R-9 the public health check does not reveal how many accounts the workspace holds", () => {
  it("omits the account count while sign-in is on", async () => {
    const prev = { auth: process.env.GTMX_AUTH, dir: process.env.PGLITE_DIR };
    process.env.GTMX_AUTH = "on";
    process.env.PGLITE_DIR = "memory";
    try {
      const { GET } = await import("../../app/api/health/route");
      const res = await GET(new Request("http://localhost/api/health"), {} as never);
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body).not.toHaveProperty("accounts");
    } finally {
      process.env.GTMX_AUTH = prev.auth;
      process.env.PGLITE_DIR = prev.dir;
    }
  });
});

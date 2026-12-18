import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db } from "../db/create";
import * as S from "../db/schema";
import { nameKey } from "../lib/normalize";
import { getOwnerBrief, listBriefOwners, resolvePeriod } from "./briefs";

let db: Db;
const NOW = new Date("2026-12-18T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
let anna: string, ben: string, acme: string, bolt: string, quiet: string;

beforeAll(async () => {
  db = await createDb({ pgliteDir: "memory" });
  const [a, b] = await db
    .insert(S.teammates)
    .values([
      { name: "Anna Example", email: "anna@example.test" },
      { name: "Ben Example", email: "ben@example.test" },
      { name: "Me", email: "me@example.test", isMe: true },
    ])
    .returning();
  anna = a.id;
  ben = b.id;
  const mk = async (name: string, ownerId: string) => {
    const [r] = await db.insert(S.accounts).values({ name, nameKey: nameKey(name), ownerId, status: "engaged" }).returning();
    return r.id;
  };
  acme = await mk("Acme Oy", anna);
  quiet = await mk("Quiet Oy", anna);
  bolt = await mk("Bolt Oy", ben);
  await db.insert(S.interactions).values([
    { accountId: acme, channel: "email", direction: "inbound", occurredAt: daysAgo(3), subject: "Pricing", summary: "Asked for pricing" },
    { accountId: acme, channel: "call", direction: "outbound", occurredAt: daysAgo(20), subject: "Old call" },
    { accountId: bolt, channel: "email", direction: "outbound", occurredAt: daysAgo(5), subject: "Intro" },
  ]);
  await db.insert(S.tasks).values([
    { type: "request", title: "Find finance lead", accountId: acme, fromTeammateId: anna, dueAt: daysAgo(-2) },
    { type: "request", title: "Someone else's", accountId: acme, fromTeammateId: ben },
    { type: "follow_up", title: "Send case study", accountId: acme, dueAt: daysAgo(-5) },
  ]);
  await db.insert(S.opportunities).values({ accountId: acme, ownerId: anna, stage: "proposal", nextStep: "Review proposal" });
});
afterAll(async () => {
  await db.$close?.();
});

describe("resolvePeriod", () => {
  it("presets and custom", () => {
    expect(resolvePeriod("2w", undefined, undefined, NOW).from.getTime()).toBe(daysAgo(14).getTime());
    expect(resolvePeriod("month", undefined, undefined, NOW).from.getTime()).toBe(daysAgo(30).getTime());
    const c = resolvePeriod("custom", "2026-12-01", "2026-12-07", NOW);
    expect(c.kind).toBe("custom");
    expect(c.to.toISOString()).toBe("2026-12-07T23:59:59.999Z");
  });
  it("falls back on bad custom input", () => {
    expect(resolvePeriod("custom", "nope", undefined, NOW).kind).toBe("2w");
    expect(resolvePeriod("custom", "2026-12-10", "2026-12-01", NOW).kind).toBe("2w");
  });
});

describe("listBriefOwners", () => {
  it("groups by owner and excludes me", async () => {
    const owners = await listBriefOwners(db, resolvePeriod("2w", undefined, undefined, NOW));
    expect(owners.map((o) => o.name)).toEqual(["Anna Example", "Ben Example"]);
    const a = owners[0];
    expect(a.accountCount).toBe(2);
    expect(a.activeAccounts).toBe(1);
    expect(a.interactions).toBe(1);
    expect(owners[1].accountCount).toBe(1);
  });
  it("filters by period", async () => {
    const month = await listBriefOwners(db, resolvePeriod("month", undefined, undefined, NOW));
    expect(month[0].interactions).toBe(2);
  });
});

describe("getOwnerBrief", () => {
  it("includes only accounts with news and scopes requests to the owner", async () => {
    const b = await getOwnerBrief(db, anna, resolvePeriod("2w", undefined, undefined, NOW));
    expect(b?.totalAccounts).toBe(2);
    expect(b?.accounts.map((x) => x.name)).toEqual(["Acme Oy"]);
    const acct = b!.accounts[0];
    expect(acct.interactions).toHaveLength(1);
    expect(acct.requests.map((r) => r.title)).toEqual(["Find finance lead"]);
    expect(acct.opportunities[0].stage).toBe("proposal");
    expect(acct.nextSteps.map((n) => n.title).sort()).toEqual(["Review proposal", "Send case study"]);
  });
  it("widening the period pulls in older interactions", async () => {
    const b = await getOwnerBrief(db, anna, resolvePeriod("month", undefined, undefined, NOW));
    expect(b!.accounts[0].interactionCount).toBe(2);
  });
  it("returns null for an unknown owner", async () => {
    expect(await getOwnerBrief(db, "00000000-0000-4000-8000-000000000000", resolvePeriod("2w"))).toBeNull();
  });
});

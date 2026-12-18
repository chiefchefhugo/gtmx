import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createDb, type Db } from "../db/create";
import * as S from "../db/schema";
import { nameKey } from "../lib/normalize";
import { HttpError } from "../http";
import { STAGES } from "@/lib/types";
import { listAccounts } from "./accounts";
import { getDashboard } from "./dashboard";
import { createOpportunity, getPipeline, updateOpportunity } from "./pipeline";
import { createTask, updateTask } from "./tasks";
import { createTeammate, rotateRequestToken, submitRequest } from "./team";

let db: Db;
beforeAll(async () => {
  db = await createDb({ pgliteDir: "memory" });
});
afterAll(async () => {
  await db.$close?.();
});

async function mkAccount(name: string, status: "prospect" | "engaged" | "customer" = "prospect") {
  const [a] = await db.insert(S.accounts).values({ name, nameKey: nameKey(name), status }).returning();
  return a;
}

describe("tasks", () => {
  it("done sets completedAt, reopening clears it", async () => {
    const t = await createTask(db, { type: "follow_up", title: "Ping" });
    const done = await updateTask(db, t.id, { status: "done" });
    expect(done?.completedAt).toBeInstanceOf(Date);
    const open = await updateTask(db, t.id, { status: "open" });
    expect(open?.completedAt).toBeNull();
  });

  it("snoozed requires snoozedUntil", async () => {
    const t = await createTask(db, { type: "call", title: "Call" });
    await expect(updateTask(db, t.id, { status: "snoozed" })).rejects.toBeInstanceOf(HttpError);
    const until = new Date(Date.now() + 86_400_000);
    const s = await updateTask(db, t.id, { status: "snoozed", snoozedUntil: until });
    expect(s?.status).toBe("snoozed");
    expect(s?.snoozedUntil?.getTime()).toBe(until.getTime());
  });

  it("returns null for a missing task", async () => {
    expect(await updateTask(db, "00000000-0000-4000-8000-000000000000", { title: "x" })).toBeNull();
  });
});

describe("pipeline", () => {
  it("won/lost require closedReason; won makes the account a customer", async () => {
    const acc = await mkAccount("Won Oy");
    const opp = await createOpportunity(db, { accountId: acc.id });
    const [afterOpen] = await db.select().from(S.accounts).where(eq(S.accounts.id, acc.id));
    expect(afterOpen.status).toBe("engaged");

    await expect(updateOpportunity(db, opp.id, { stage: "won" })).rejects.toBeInstanceOf(HttpError);
    await expect(updateOpportunity(db, opp.id, { stage: "lost", closedReason: "  " })).rejects.toBeInstanceOf(HttpError);

    const won = await updateOpportunity(db, opp.id, { stage: "won", closedReason: "Signed\nfor 12 months" });
    expect(won?.closedReason).toBe("Signed for 12 months");
    const [after] = await db.select().from(S.accounts).where(eq(S.accounts.id, acc.id));
    expect(after.status).toBe("customer");
  });

  it("getPipeline has every stage key with account names", async () => {
    const p = await getPipeline(db);
    expect(Object.keys(p).sort()).toEqual([...STAGES].sort());
    expect(p.won[0]?.accountName).toBe("Won Oy");
  });
});

describe("team requests", () => {
  it("creates a request task via token; unknown token fails", async () => {
    const tm = await createTeammate(db, { name: "Anna", email: "anna@example.com" });
    const acc = await mkAccount("Match Oy");
    const t1 = await submitRequest(db, tm.requestLinkToken!, { accountName: "Match Oyj", what: "Intro please", dueDate: "2027-01-15" });
    expect(t1).toMatchObject({ type: "request", source: "request_link", fromTeammateId: tm.id, accountId: acc.id });
    expect(t1.dueAt).toBeInstanceOf(Date);

    const t2 = await submitRequest(db, tm.requestLinkToken!, { accountName: "Nobody Ltd", what: "Look up", context: "urgent" });
    expect(t2.accountId).toBeNull();
    expect(t2.context).toContain("Nobody Ltd");
    expect(t2.context).toContain("urgent");

    await expect(submitRequest(db, tm.requestLinkToken!, { what: "x".repeat(501) })).rejects.toBeInstanceOf(HttpError);
    await expect(submitRequest(db, "nope-nope-nope-nope-nope", { what: "hi" })).rejects.toMatchObject({ status: 404 });
  });

  it("rotating the token revokes the old one", async () => {
    const tm = await createTeammate(db, { name: "Bo", email: "bo@example.com" });
    const old = tm.requestLinkToken!;
    const rotated = await rotateRequestToken(db, tm.id);
    expect(rotated?.requestLinkToken).not.toBe(old);
    await expect(submitRequest(db, old, { what: "hi" })).rejects.toMatchObject({ status: 404 });
  });
});

describe("listAccounts paging", () => {
  it("cursor pages have no duplicates (name and recent sorts)", async () => {
    await db.insert(S.accounts).values(
      Array.from({ length: 30 }, (_, i) => {
        const name = `Pager ${i % 10} Company ${i}`; // repeated prefixes stress ties
        return { name, nameKey: nameKey(i % 3 === 0 ? "Pager Same" : name), lastTouchAt: i % 2 ? new Date(2026, 0, 1 + (i % 5)) : null };
      }),
    );
    for (const sort of ["name", "recent"] as const) {
      const seen = new Set<string>();
      let cursor: string | null = null;
      let pages = 0;
      do {
        const page = await listAccounts(db, { q: "pager", sort, limit: 7, cursor });
        for (const it of page.items) {
          expect(seen.has(it.id)).toBe(false);
          seen.add(it.id);
        }
        cursor = page.nextCursor;
        pages++;
      } while (cursor && pages < 20);
      expect(seen.size).toBe(30);
    }
  });
});

describe("dashboard", () => {
  it("has pipeline counts for all stages", async () => {
    const d = await getDashboard(db);
    expect(Object.keys(d.pipeline).sort()).toEqual([...STAGES].sort());
    expect(d.pipeline.won).toBeGreaterThanOrEqual(1);
  });
});

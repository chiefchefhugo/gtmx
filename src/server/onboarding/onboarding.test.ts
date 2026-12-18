import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db } from "../db/create";
import * as S from "../db/schema";
import { nameKey } from "../lib/normalize";
import { getProfile, saveProfile } from "../auth/profile";
import { assembleDraftInput } from "../drafting/assemble";
import { generateDraft } from "../drafting/pipeline";
import { buildWritingBrief, renderBrief } from "../mcp/brief";
import { draftUser } from "../integrations/ai/prompts";
import { getWeekly } from "../queries/weekly";
import { buildChecklist, loadChecklist } from "./checklist";
import { setWeeklyGoal } from "./goal";
import {
  completeWelcome,
  demoShell,
  getDemoState,
  getWelcome,
  isDemoMode,
  recordMilestone,
  resetWelcome,
  restartDemoGuide,
  setDemoDismissed,
  shouldShowWelcome,
} from "./state";

let db: Db;
let contactId: string;
let accountId: string;

beforeAll(async () => {
  db = await createDb({ pgliteDir: "memory" });
  await db.insert(S.teammates).values({ name: "Test Seller", email: "seller@gtmx.example", isMe: true });
  const [acc] = await db.insert(S.accounts).values({ name: "Harbour Testing Oy", nameKey: nameKey("Harbour Testing Oy"), hqCountry: "FI", industry: "Logistics" }).returning();
  accountId = acc.id;
  await db.insert(S.accountFacts).values({ accountId, claim: "Opened a depot in Rotterdam this autumn.", source: "import", category: "expansion" });
  const [c] = await db.insert(S.contacts).values({ accountId, fullName: "Mira Testinen", firstName: "Mira", title: "Finance director", email: "mira@harbour.example", language: "en" }).returning();
  contactId = c.id;
});
afterAll(async () => {
  await db.$close?.();
});

describe("welcome flag", () => {
  it("is open until completed, then closed, and replay can reset it", async () => {
    expect((await getWelcome(db)).done).toBe(false);
    expect(await shouldShowWelcome(db, true)).toBe(true);
    expect(await shouldShowWelcome(db, false)).toBe(false); // sign-in off: nobody signs in for the first time
    await completeWelcome(db, true, new Date("2026-12-18T09:00:00Z"));
    expect(await getWelcome(db)).toEqual({ done: true, at: "2026-12-18T09:00:00.000Z", skipped: true });
    expect(await shouldShowWelcome(db, true)).toBe(false);
    await resetWelcome(db);
    expect((await getWelcome(db)).done).toBe(false);
  });
});

describe("demo mode and strip state", () => {
  it("is only on with GTMX_DEMO=1", async () => {
    expect(isDemoMode({ GTMX_DEMO: "1" } as unknown as NodeJS.ProcessEnv)).toBe(true);
    expect(isDemoMode({ GTMX_DEMO: "0" } as unknown as NodeJS.ProcessEnv)).toBe(false);
    expect(isDemoMode({} as unknown as NodeJS.ProcessEnv)).toBe(false);
    expect(await demoShell(db)).toBeNull();
  });
  it("remembers dismissal", async () => {
    await setDemoDismissed(db, true);
    expect((await getDemoState(db)).dismissed).toBe(true);
    await setDemoDismissed(db, false);
    expect((await getDemoState(db)).dismissed).toBe(false);
  });
});

describe("Try this checklist", () => {
  it("builds six items from facts", () => {
    const empty = buildChecklist({ milestones: {}, regeneratedAt: null, callLoggedAt: null }, "2026-12-18T00:00:00Z");
    expect(empty.total).toBe(6);
    expect(empty.done).toBe(0);
    const some = buildChecklist({ milestones: { palette: "2026-12-18T10:00:00Z" }, regeneratedAt: "2026-12-18T11:00:00Z", callLoggedAt: null }, "2026-12-18T00:00:00Z");
    expect(some.items.filter((i) => i.done).map((i) => i.id)).toEqual(["draft_regenerate", "palette"]);
  });

  it("ticks from real rows created after the guide started, and screen steps persist once", async () => {
    const start = new Date(Date.now() - 1000);
    await restartDemoGuide(db, start);
    let c = await loadChecklist(db);
    expect(c.done).toBe(0);

    // A draft and one regenerate (stub AI): both versions are real rows.
    const first = await generateDraft(db, { contactId });
    expect(first.status).toBe("ok");
    if (first.status !== "ok") return;
    c = await loadChecklist(db);
    expect(c.items.find((i) => i.id === "draft_regenerate")!.done).toBe(false); // one version is not a regenerate
    await generateDraft(db, { draftId: first.draft.id, contactId });
    c = await loadChecklist(db);
    expect(c.items.find((i) => i.id === "draft_regenerate")!.done).toBe(true);

    // A logged call.
    expect(c.items.find((i) => i.id === "call_logged")!.done).toBe(false);
    await db.insert(S.interactions).values({ accountId, channel: "call", direction: "outbound", occurredAt: new Date(), summary: "Spoke briefly." });
    c = await loadChecklist(db);
    expect(c.items.find((i) => i.id === "call_logged")!.done).toBe(true);

    // Screen steps: stored once, the first time wins.
    await recordMilestone(db, "palette", new Date("2026-12-18T10:00:00Z"));
    await recordMilestone(db, "palette", new Date("2026-12-18T12:00:00Z"));
    expect((await getDemoState(db)).milestones.palette).toBe("2026-12-18T10:00:00.000Z");
    c = await loadChecklist(db);
    expect(c.done).toBe(3);

    // Starting over forgets everything before it.
    await restartDemoGuide(db, new Date(Date.now() + 5000));
    expect((await loadChecklist(db)).done).toBe(0);
  });
});

describe("weekly goal", () => {
  it("saves into the setting Today reads", async () => {
    expect(await setWeeklyGoal(db, 12)).toBe(12);
    expect((await getWeekly(db)).goal).toBe(12);
    await expect(setWeeklyGoal(db, 0)).rejects.toThrow();
  });
});

describe("what I sell", () => {
  it("is kept when a later save omits it", async () => {
    await saveProfile(db, { name: "Test Seller", emailSignature: "", defaultLanguage: "en", timeZone: "Europe/London", sells: "Payroll software for recruitment agencies" });
    await saveProfile(db, { name: "Test Seller", emailSignature: "Best", defaultLanguage: "en", timeZone: "Europe/London" });
    expect((await getProfile(db)).sells).toBe("Payroll software for recruitment agencies");
    await saveProfile(db, { name: "Test Seller", emailSignature: "Best", defaultLanguage: "en", timeZone: "Europe/London", sells: "" });
    expect((await getProfile(db)).sells).toBe("");
    await saveProfile(db, { name: "Test Seller", emailSignature: "", defaultLanguage: "en", timeZone: "Europe/London", sells: "Payroll software for recruitment agencies" });
  });

  it("flows into the draft input, the connector brief and the stub draft", async () => {
    const a = await assembleDraftInput(db, { contactId, channel: "email" });
    expect(a.input.sellerOffer).toBe("Payroll software for recruitment agencies");

    const text = renderBrief(await buildWritingBrief(db, { contactId, channel: "email" }));
    expect(text).toContain("what the seller sells (their words): Payroll software for recruitment agencies");

    expect(draftUser(a.input)).toContain("Payroll software for recruitment agencies");
    const r = await generateDraft(db, { contactId, channel: "call" });
    expect(r.status).toBe("ok");
  });

  it("is absent from the brief when the owner has not said", async () => {
    await saveProfile(db, { name: "Test Seller", emailSignature: "", defaultLanguage: "en", timeZone: "Europe/London", sells: "" });
    const text = renderBrief(await buildWritingBrief(db, { contactId, channel: "email" }));
    expect(text).not.toContain("what the seller sells");
  });
});

import { describe, expect, it } from "vitest";
import {
  DEFAULT_CONFIG,
  businessDaysBetween,
  rankSuggestions,
  scoreContact,
  type ContactSignals,
  type Excluded,
  type Suggestion,
} from "./next";

const NOW = new Date("2026-12-18T09:00:00Z"); // a Friday
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
const inDays = (n: number) => new Date(NOW.getTime() + n * 86_400_000).toISOString().slice(0, 10);

function base(over: Partial<ContactSignals> = {}): ContactSignals {
  return {
    contactId: "c1",
    accountId: "a1",
    accountName: "Test Oy",
    contactName: "Alex Test",
    title: "CFO",
    function: "Finance",
    seniority: "c_level",
    status: "active",
    doNotContact: false,
    hasEmail: true,
    hasPhone: false,
    hasLinkedin: false,
    lastTouchAt: daysAgo(100),
    lastOutboundAt: daysAgo(100),
    lastInboundAt: null,
    accountLastOutboundAt: daysAgo(100),
    outboundCount: 1,
    replyCount: 0,
    positiveReplyCount: 0,
    meetingCount: 0,
    lastInboundCategory: null,
    holdUntil: null,
    accountStarred: false,
    ownedByMe: false,
    accountStatus: "prospect",
    drivers: [],
    triggers: [],
    keyDate: null,
    openTeamRequests: 0,
    ...over,
  };
}
const score = (c: ContactSignals, cfg = DEFAULT_CONFIG) => scoreContact(c, NOW, cfg);
const ok = (r: Suggestion | Excluded): Suggestion => {
  if (!("score" in r)) throw new Error(`excluded: ${r.why}`);
  return r;
};
const why = (r: Suggestion | Excluded) => ("why" in r ? r.why : null);
const pts = (s: Suggestion, key: string) => s.components.find((c) => c.key === key)?.points ?? 0;

describe("weights", () => {
  it("a near driver beats a far one, and more entities beat fewer", () => {
    const near = ok(score(base({ drivers: [{ name: "Poland KSeF", countries: ["PL"], date: inDays(14), entityCount: 1 }] })));
    const far = ok(score(base({ drivers: [{ name: "Poland KSeF", countries: ["PL"], date: inDays(200), entityCount: 1 }] })));
    const many = ok(score(base({ drivers: [{ name: "Poland KSeF", countries: ["PL"], date: inDays(14), entityCount: 3 }] })));
    expect(pts(near, "driver")).toBeGreaterThan(pts(far, "driver"));
    expect(pts(many, "driver")).toBeGreaterThan(pts(near, "driver"));
  });

  it("driver dominates, then key date, then the quiet contact", () => {
    const m = ok(score(base({ drivers: [{ name: "Poland KSeF", countries: ["PL"], date: inDays(14), entityCount: 2 }] })));
    const k = ok(score(base({ keyDate: { date: inDays(0), reason: "Asked to come back" } })));
    const q = ok(score(base()));
    expect(m.score).toBeGreaterThan(k.score);
    expect(k.score).toBeGreaterThan(q.score);
  });

  it("engagement, seniority fit, starred, owner and team requests each add points", () => {
    const plain = ok(score(base({ function: "Marketing", seniority: "specialist" })));
    const fit = ok(score(base()));
    expect(fit.score).toBeGreaterThan(plain.score);
    const engaged = ok(score(base({ replyCount: 2, positiveReplyCount: 1, meetingCount: 1, lastInboundAt: daysAgo(40), lastOutboundAt: daysAgo(30) })));
    expect(pts(engaged, "engagement")).toBeGreaterThan(0);
    const extras = ok(score(base({ accountStarred: true, ownedByMe: true, openTeamRequests: 2 })));
    expect(extras.score - fit.score).toBeCloseTo(DEFAULT_CONFIG.weights.starred + DEFAULT_CONFIG.weights.owner + DEFAULT_CONFIG.weights.team, 0);
  });

  it("a recent trigger adds points and can lead the angle", () => {
    const s = ok(score(base({ lastOutboundAt: null, outboundCount: 0, lastTouchAt: null, triggers: [{ type: "funding", title: "Raised a Series B", date: inDays(-5) }] })));
    expect(pts(s, "trigger")).toBeGreaterThan(0);
  });

  it("an unanswered reply outranks plain quiet and picks email", () => {
    const s = ok(score(base({ lastInboundAt: daysAgo(2), lastOutboundAt: daysAgo(4), replyCount: 1, hasPhone: true })));
    expect(s.signal).toBe("Replied");
    expect(s.channel).toBe("email");
    expect(s.angle).toBe("Answer their reply");
  });
});

describe("penalties and exclusions", () => {
  it.each([
    ["unsubscribed", { doNotContact: true }],
    ["unsubscribed", { lastInboundCategory: "unsubscribe" }],
    ["bounced", { status: "bounced" as const }],
    ["left company", { status: "left" as const }],
    ["account paused", { accountStatus: "paused" as const }],
  ])("never suggests: %s", (reason, over) => {
    expect(why(score(base(over)))).toBe(reason);
  });

  it("holds the person until the not-now / snooze date", () => {
    expect(why(score(base({ holdUntil: new Date(NOW.getTime() + 86_400_000) })))).toBe("on hold");
    expect(score(base({ holdUntil: new Date(NOW.getTime() - 86_400_000) }))).toHaveProperty("score");
  });

  it("out of office is a soft penalty", () => {
    const normal = ok(score(base()));
    const ooo = ok(score(base({ lastInboundCategory: "out_of_office", lastInboundAt: daysAgo(3), lastOutboundAt: daysAgo(100) })));
    expect(ooo.score).toBeLessThan(normal.score);
  });

  it("writing to a colleague this week costs points", () => {
    const solo = ok(score(base()));
    const crowded = ok(score(base({ accountLastOutboundAt: daysAgo(1) })));
    expect(crowded.score).toBeCloseTo(solo.score - DEFAULT_CONFIG.weights.crowding, 1);
  });
});

describe("min gap rule", () => {
  it("counts business days only", () => {
    // Fri 11 Dec to Fri 18 Dec = 5 business days.
    expect(businessDaysBetween(new Date("2026-12-11T09:00:00Z"), NOW)).toBe(5);
    // Fri to the following Mon = 1.
    expect(businessDaysBetween(new Date("2026-12-18T09:00:00Z"), new Date("2026-12-21T09:00:00Z"))).toBe(1);
  });

  it("blocks anyone written to inside the gap, allows exactly the gap", () => {
    expect(why(score(base({ lastOutboundAt: daysAgo(1) })))).toBe("contacted recently"); // Thu
    expect(why(score(base({ lastOutboundAt: daysAgo(4) })))).toBe("contacted recently"); // Mon 14 Dec: 4 business days
    expect(score(base({ lastOutboundAt: daysAgo(7) }))).toHaveProperty("score"); // Fri 11 Dec: 5 business days
  });

  it("is configurable", () => {
    const cfg = { ...DEFAULT_CONFIG, minGapBusinessDays: 2 };
    expect(score(base({ lastOutboundAt: daysAgo(3) }), cfg)).toHaveProperty("score");
    expect(why(score(base({ lastOutboundAt: daysAgo(1) }), cfg))).toBe("contacted recently");
  });

  it("does not apply when they replied and wait for an answer", () => {
    const r = score(base({ lastOutboundAt: daysAgo(2), lastInboundAt: daysAgo(1), replyCount: 1 }));
    expect(r).toHaveProperty("score");
  });
});

describe("feedback", () => {
  const fb = (features: string[], ageDays = 1, accountId: string | null = "other") => ({ contactId: "x", accountId, features, at: daysAgo(ageDays).toISOString() });
  const driver = { drivers: [{ name: "Poland KSeF", countries: ["PL"], date: inDays(30), entityCount: 1 }] };

  it("down-weights people who share a trait with a rejected one", () => {
    const before = ok(score(base(driver)));
    const after = ok(score(base(driver), { ...DEFAULT_CONFIG, feedback: [fb(["function:finance", "country:PL"])] }));
    expect(after.score).toBeLessThan(before.score);
    expect(after.components.some((c) => c.key === "feedback")).toBe(true);
  });

  it("ignores unrelated feedback, and fades with age", () => {
    const before = ok(score(base(driver)));
    expect(ok(score(base(driver), { ...DEFAULT_CONFIG, feedback: [fb(["function:hr"])] })).score).toBe(before.score);
    const fresh = ok(score(base(driver), { ...DEFAULT_CONFIG, feedback: [fb(["function:finance"], 1)] })).score;
    const old = ok(score(base(driver), { ...DEFAULT_CONFIG, feedback: [fb(["function:finance"], 80)] })).score;
    const gone = ok(score(base(driver), { ...DEFAULT_CONFIG, feedback: [fb(["function:finance"], 120)] })).score;
    expect(fresh).toBeLessThan(old);
    expect(old).toBeLessThan(before.score);
    expect(gone).toBe(before.score);
  });

  it("is capped so one habit cannot bury everyone", () => {
    const many = Array.from({ length: 50 }, () => fb(["function:finance", "seniority:c_level", "country:PL"]));
    const r = ok(score(base({ ...driver, keyDate: { date: inDays(0), reason: "x" } }), { ...DEFAULT_CONFIG, feedback: many }));
    expect(pts(r, "feedback")).toBeGreaterThanOrEqual(-DEFAULT_CONFIG.weights.feedbackCap);
  });
});

describe("reason, channel and angle", () => {
  it("reads like a sentence a human would write", () => {
    const s = ok(
      score(
        base({
          drivers: [{ name: "Poland KSeF", countries: ["PL"], date: inDays(14), entityCount: 3 }],
          lastTouchAt: new Date("2026-08-10T00:00:00Z"),
          lastOutboundAt: new Date("2026-08-10T00:00:00Z"),
        }),
      ),
    );
    expect(s.reason).toBe("Poland KSeF in 14 days · 3 entities · no touch since Aug");
    expect(s.signal).toBe("Driver");
    expect(s.angle).toContain("Poland KSeF");
  });

  it("uses the driver's own name, for any kind of driver, and scores ongoing ones moderately", () => {
    const s = ok(score(base({ drivers: [{ name: "Nordic logistics fair", countries: [], date: inDays(45), entityCount: 1 }] })));
    expect(s.reason).toContain("Nordic logistics fair in 45 days");
    const ongoing = ok(score(base({ drivers: [{ name: "Budget season", countries: [], date: null, entityCount: 1 }] })));
    expect(ongoing.reason).toContain("Budget season (ongoing)");
    const near = ok(score(base({ drivers: [{ name: "Fair", countries: [], date: inDays(14), entityCount: 1 }] })));
    expect(pts(ongoing, "driver")).toBeGreaterThan(0);
    expect(pts(ongoing, "driver")).toBeLessThan(pts(near, "driver"));
  });

  it("chooses a channel from what we can reach and how it went", () => {
    expect(ok(score(base())).channel).toBe("email");
    expect(ok(score(base({ hasEmail: false, hasLinkedin: true }))).channel).toBe("linkedin");
    expect(ok(score(base({ hasEmail: false, hasPhone: true }))).channel).toBe("call");
    // Two unanswered emails: switch channel; C-level with a phone gets a call.
    expect(ok(score(base({ outboundCount: 2, hasLinkedin: true }))).channel).toBe("linkedin");
    expect(ok(score(base({ outboundCount: 2, hasLinkedin: true, hasPhone: true }))).channel).toBe("call");
  });

  it("never-contacted people get an introduction angle", () => {
    const s = ok(score(base({ lastOutboundAt: null, lastTouchAt: null, outboundCount: 0 })));
    expect(s.reason).toMatch(/never contacted/i);
    expect(s.angle).toMatch(/Introduction/);
  });
});

describe("ranking", () => {
  it("is deterministic and picks one person per account", () => {
    const a = base({ contactId: "c1", contactName: "Ann", drivers: [{ name: "Poland KSeF", countries: ["PL"], date: inDays(20), entityCount: 2 }] });
    const a2 = base({ contactId: "c2", contactName: "Bob", function: "Marketing", seniority: "specialist" });
    const b = base({ contactId: "c3", accountId: "a2", accountName: "Other Oy" });
    const x = rankSuggestions([a2, b, a], NOW);
    const y = rankSuggestions([a, a2, b], NOW);
    expect(x.items.map((i) => i.contactId)).toEqual(y.items.map((i) => i.contactId));
    expect(x.items.map((i) => i.accountId)).toEqual(["a1", "a2"]);
    expect(x.items[0].contactName).toBe("Ann");
  });
});

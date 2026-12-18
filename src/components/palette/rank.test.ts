import { describe, expect, it } from "vitest";
import { ACTIONS, hitsToItems, parseRecents, pushRecent, rankItems, score, type PaletteItem } from "./rank";

describe("score", () => {
  it("orders exact > prefix > word prefix > substring", () => {
    const s = ["pipeline", "pipeline view", "go to pipeline", "mypipelines"].map((l) => score("pipeline", l));
    expect(s[0]).toBeGreaterThan(s[1]);
    expect(s[1]).toBeGreaterThan(s[2]);
    expect(s[2]).toBeGreaterThan(s[3]);
    expect(s[3]).toBeGreaterThan(0);
  });
  it("is accent and case insensitive, and 0 for no match", () => {
    expect(score("OY", "Kämpi oy")).toBeGreaterThan(0);
    expect(score("kampi", "Kämpi Oy")).toBeGreaterThan(0);
    expect(score("zzz", "Pipeline")).toBe(0);
  });
  it("matches keywords", () => {
    expect(score("csv", "Import accounts", ["csv"])).toBeGreaterThan(0);
  });
});

describe("rankItems", () => {
  it("ranks actions for a query", () => {
    expect(rankItems(ACTIONS, "pipe")[0].label).toBe("Go to Pipeline");
    expect(rankItems(ACTIONS, "new")[0].label).toBe("New draft");
    expect(rankItems(ACTIONS, "settings")[0].label).toBe("Settings");
  });
  it("keeps declared order for ties", () => {
    const out = rankItems([{ label: "b one" }, { label: "a one" }], "one");
    expect(out.map((x) => x.label)).toEqual(["b one", "a one"]);
  });
});

describe("recents", () => {
  const item = (n: number): PaletteItem => ({ id: String(n), kind: "account", label: `A${n}`, href: `/accounts/${n}` });
  it("puts newest first, dedupes by href, caps", () => {
    let list: PaletteItem[] = [];
    for (let i = 0; i < 8; i++) list = pushRecent(list, item(i));
    expect(list).toHaveLength(6);
    list = pushRecent(list, item(5));
    expect(list[0].href).toBe("/accounts/5");
    expect(list.filter((r) => r.href === "/accounts/5")).toHaveLength(1);
    expect(list[0].kind).toBe("recent");
  });
  it("parses safely", () => {
    expect(parseRecents("not json")).toEqual([]);
    expect(parseRecents(JSON.stringify([{ label: "x", href: "https://evil.test" }, { label: "ok", href: "/pipeline" }])).map((r) => r.href)).toEqual(["/pipeline"]);
  });
});

describe("hitsToItems", () => {
  it("maps hits and adds one draft action for the top contact", () => {
    const items = hitsToItems([
      { kind: "account", id: "a1", title: "Acme", subtitle: null },
      { kind: "contact", id: "c1", accountId: "a1", title: "Ann", subtitle: null },
      { kind: "contact", id: "c2", accountId: null, title: "Bob", subtitle: null },
    ]);
    expect(items.map((i) => i.href)).toEqual(["/accounts/a1", "/accounts/a1", "/drafts/new?contactId=c1", "/accounts"]);
  });
});

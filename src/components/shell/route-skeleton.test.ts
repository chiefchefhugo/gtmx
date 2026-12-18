import { describe, expect, it } from "vitest";
import { directionFor, skeletonShownFor } from "./page-transition";
import { routeSkeleton } from "./route-skeleton";

describe("routeSkeleton", () => {
  it("has a skeleton for every app screen", () => {
    for (const p of ["/", "/accounts", "/accounts/abc", "/drafts", "/drafts/new", "/drafts/x", "/team", "/pipeline", "/briefs", "/briefs/1", "/settings", "/import"]) {
      expect(routeSkeleton(p), p).toBeTruthy();
    }
  });
  it("leaves downloads, API, public and unknown paths alone", () => {
    for (const p of ["/api/settings/export", "/r/token", "/signin", "/offline.html", "/accounts/a/b", "/nope"]) {
      expect(routeSkeleton(p), p).toBeNull();
    }
  });
  it("ignores query and hash", () => {
    expect(routeSkeleton("/accounts?country=DE#x")).toBeTruthy();
  });
});

describe("directionFor", () => {
  it("slides by nav order and fades a screen whose skeleton already slid in", () => {
    expect(directionFor("/", "/accounts")).toBe("forward");
    expect(directionFor("/accounts", "/")).toBe("back");
    expect(directionFor("/accounts", "/accounts/1")).toBe("up");
    skeletonShownFor("/accounts");
    expect(directionFor("/", "/accounts")).toBe("fade");
    skeletonShownFor(null);
    expect(directionFor(null, "/")).toBe("none");
  });
});

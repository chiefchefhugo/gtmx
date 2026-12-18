import { describe, expect, it } from "vitest";
import { createGraphM365 } from "./graph";

describe("graph listEvents (calendarView)", () => {
  it("pages, requests UTC, lowercases attendees and normalises times", async () => {
    const urls: string[] = [];
    const pages = [
      {
        value: [
          {
            id: "e1",
            subject: "Intro",
            start: { dateTime: "2026-12-22T10:00:00.0000000" },
            end: { dateTime: "2026-12-22T10:30:00.0000000" },
            organizer: { emailAddress: { name: "Me", address: "me@gtmx.example" } },
            attendees: [{ type: "required", emailAddress: { name: "Aino", address: "Aino@Prospect.example" } }, { type: "resource", emailAddress: { address: "room@gtmx.example" } }],
          },
        ],
        "@odata.nextLink": "https://graph.microsoft.com/v1.0/me/calendarView?page=2",
      },
      { value: [{ id: "e2", start: { dateTime: "2026-12-23T10:00:00" }, end: { dateTime: "2026-12-23T11:00:00" }, isCancelled: true, attendees: [] }] },
    ];
    const f = (async (input: string | URL | Request, init: RequestInit = {}) => {
      urls.push(String(input));
      expect((init.headers as Record<string, string>).Prefer).toContain("UTC");
      return new Response(JSON.stringify(pages.shift()), { status: 200 });
    }) as typeof fetch;
    const evs = await createGraphM365({ fetch: f, getAccessToken: async () => "t" }).listEvents("2026-12-20T00:00:00Z", "2026-12-31T00:00:00Z");
    expect(urls[0]).toContain("/me/calendarView?startDateTime=2026-12-20T00%3A00%3A00Z");
    expect(evs).toHaveLength(2);
    expect(evs[0]).toMatchObject({ id: "e1", start: "2026-12-22T10:00:00.000Z", attendees: [{ address: "aino@prospect.example", type: "required" }, { address: "room@gtmx.example", type: "resource" }] });
    expect(evs[1].isCancelled).toBe(true);
  });
});

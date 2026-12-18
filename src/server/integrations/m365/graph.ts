/**
 * Microsoft Graph implementation of M365Provider (GTMX_M365_MODE=graph). Read-only:
 * delegated Mail.Read, Calendars.ReadBasic, User.ReadBasic.All, offline_access. It never sends mail.
 *
 * Hand-rolled on fetch (no SDK): four endpoints, so a client library would add weight without removing
 * meaningful code, and fetch is trivially mocked in tests.
 *
 * Robustness: follows @odata.nextLink paging, restarts a delta sync after 410 Gone, honours Retry-After
 * on 429/503/504, and retries once with a fresh token after 401.
 */
import type { CalendarAttendee, CalendarEvent, DirectoryPerson, MailAddress, MailDelta, MailMessage, M365Provider, Schedule } from "./types";

export const GRAPH = "https://graph.microsoft.com/v1.0";

export type GraphDeps = {
  /** Returns a valid access token; `force` asks for a refresh (after a 401). */
  getAccessToken: (opts?: { force?: boolean }) => Promise<string>;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  /** How far back the first sync of a folder reaches. Default 90 days. */
  initialSyncDays?: number;
  maxRetries?: number;
};

export class GraphError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "GraphError";
  }
}

const MESSAGE_FIELDS = [
  "id",
  "internetMessageId",
  "conversationId",
  "from",
  "toRecipients",
  "ccRecipients",
  "sentDateTime",
  "receivedDateTime",
  "subject",
  "uniqueBody",
  "bodyPreview",
  "isDraft",
].join(",");

/** Retry-After is seconds or an HTTP date. Capped at two minutes. */
export function retryAfterMs(h: string | null, attempt: number, now = Date.now()): number {
  if (h) {
    const s = Number(h);
    if (Number.isFinite(s)) return Math.min(Math.max(s, 0) * 1000, 120_000);
    const t = Date.parse(h);
    if (!Number.isNaN(t)) return Math.min(Math.max(t - now, 0), 120_000);
  }
  return Math.min(1000 * 2 ** attempt, 30_000);
}

type GAddress = { emailAddress?: { name?: string; address?: string } };
type GMessage = {
  id: string;
  internetMessageId?: string;
  conversationId?: string;
  from?: GAddress;
  sender?: GAddress;
  toRecipients?: GAddress[];
  ccRecipients?: GAddress[];
  sentDateTime?: string;
  receivedDateTime?: string;
  subject?: string;
  uniqueBody?: { contentType?: string; content?: string };
  bodyPreview?: string;
  isDraft?: boolean;
  "@removed"?: unknown;
};

const addr = (a?: GAddress): MailAddress | null =>
  a?.emailAddress?.address ? { name: a.emailAddress.name || undefined, address: a.emailAddress.address } : null;

/** Very small HTML-to-text fallback, used only if Graph ignores the text body preference. */
function textOf(body?: { contentType?: string; content?: string }): string | undefined {
  if (!body?.content) return undefined;
  if (body.contentType?.toLowerCase() !== "html") return body.content.trim();
  return body.content
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>|<\/p>|<\/div>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function toMailMessage(m: GMessage): MailMessage | null {
  if (m["@removed"] || m.isDraft) return null;
  const from = addr(m.from) ?? addr(m.sender);
  if (!from) return null;
  const subject = m.subject ?? "";
  return {
    id: m.id,
    internetMessageId: m.internetMessageId ?? m.id,
    conversationId: m.conversationId ?? m.id,
    from,
    toRecipients: (m.toRecipients ?? []).map(addr).filter((x): x is MailAddress => !!x),
    ccRecipients: (m.ccRecipients ?? []).map(addr).filter((x): x is MailAddress => !!x),
    sentDateTime: m.sentDateTime ?? m.receivedDateTime ?? new Date(0).toISOString(),
    subject,
    uniqueBody: textOf(m.uniqueBody) ?? m.bodyPreview ?? "",
    bodyPreview: m.bodyPreview ?? "",
    isAutoReply: /^(automatic reply|autoreply|out of office|automaattinen vastaus)\b/i.test(subject) || undefined,
  };
}

/** Graph returns schedule times as local date-times without an offset; we ask for UTC. */
const utcIso = (dt: string) => new Date(/[zZ]|[+-]\d\d:\d\d$/.test(dt) ? dt : `${dt}Z`).toISOString();

export type GraphProfile = { id: string; email: string; name: string; tenantDomains: string[] };

export function createGraphM365(deps: GraphDeps): M365Provider & { profile(): Promise<GraphProfile> } {
  const f = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? (() => new Date());
  const maxRetries = deps.maxRetries ?? 4;

  async function call<T>(url: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
    const full = url.startsWith("https://") ? url : `${GRAPH}${url}`;
    if (!full.startsWith(GRAPH + "/")) throw new GraphError(400, "badUrl", "Refusing to call a non-Graph URL");
    let forced = false;
    for (let attempt = 0; ; attempt++) {
      const token = await deps.getAccessToken({ force: forced });
      const res = await f(full, {
        method: init.method ?? "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
          ...init.headers,
        },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      });
      if (res.ok) return (await res.json()) as T;
      if (res.status === 401 && !forced) {
        forced = true;
        continue;
      }
      if ((res.status === 429 || res.status === 503 || res.status === 504) && attempt < maxRetries) {
        await sleep(retryAfterMs(res.headers.get("retry-after"), attempt, now().getTime()));
        continue;
      }
      let code = "error";
      let message = `Microsoft Graph returned ${res.status}`;
      try {
        const j = (await res.json()) as { error?: { code?: string; message?: string } };
        code = j.error?.code ?? code;
        message = j.error?.message ?? message;
      } catch {
        /* non-JSON error body */
      }
      throw new GraphError(res.status, code, message);
    }
  }

  async function runDelta(folder: "inbox" | "sentitems", start: string): Promise<MailDelta> {
    const messages: MailMessage[] = [];
    let url: string | undefined = start;
    for (let page = 0; url; page++) {
      if (page > 2000) throw new GraphError(500, "tooManyPages", "Delta paging did not terminate");
      const body: { value?: GMessage[]; "@odata.nextLink"?: string; "@odata.deltaLink"?: string } = await call(url, {
        headers: { Prefer: 'outlook.body-content-type="text", odata.maxpagesize=50' },
      });
      for (const m of body.value ?? []) {
        const mm = toMailMessage(m);
        if (mm) messages.push(mm);
      }
      if (body["@odata.deltaLink"]) return { messages, deltaLink: body["@odata.deltaLink"] };
      url = body["@odata.nextLink"];
    }
    throw new GraphError(500, "noDeltaLink", `Delta sync of ${folder} ended without a delta link`);
  }

  const initialUrl = (folder: "inbox" | "sentitems") => {
    const since = new Date(now().getTime() - (deps.initialSyncDays ?? 90) * 86_400_000).toISOString();
    // Encode spaces as %20 (not "+"): OData query options are parsed strictly.
    return `/me/mailFolders/${folder}/messages/delta?$select=${MESSAGE_FIELDS}&$filter=${encodeURIComponent(`receivedDateTime ge ${since}`)}`;
  };

  async function profile(): Promise<GraphProfile> {
    const u = await call<{ id: string; displayName?: string; mail?: string | null; userPrincipalName?: string }>(
      "/me?$select=id,displayName,mail,userPrincipalName",
    );
    const email = (u.mail || u.userPrincipalName || "").toLowerCase();
    const domains = [email, (u.userPrincipalName ?? "").toLowerCase()]
      .map((e) => e.split("@")[1])
      .filter((d): d is string => !!d);
    return { id: u.id, email, name: u.displayName ?? email, tenantDomains: [...new Set(domains)] };
  }

  return {
    mode: "graph",
    profile,

    async me() {
      const { email, name, tenantDomains } = await profile();
      return { email, name, tenantDomains };
    },

    async mailDelta(folder, deltaLink) {
      if (!deltaLink || !deltaLink.startsWith(GRAPH + "/")) return runDelta(folder, initialUrl(folder));
      try {
        return await runDelta(folder, deltaLink);
      } catch (e) {
        // 410 Gone: the delta token expired or the mailbox moved. Start a fresh sync window;
        // ingest is idempotent on internetMessageId, so re-reading messages is harmless.
        if (e instanceof GraphError && e.status === 410) return runDelta(folder, initialUrl(folder));
        throw e;
      }
    },

    async getSchedule(emails, startIso, endIso) {
      const out: Schedule[] = [];
      for (let i = 0; i < emails.length; i += 20) {
        const chunk = emails.slice(i, i + 20);
        const r = await call<{
          value?: {
            scheduleId: string;
            scheduleItems?: { status?: string; start: { dateTime: string }; end: { dateTime: string } }[];
            workingHours?: { startTime?: string; endTime?: string; timeZone?: { name?: string } };
            error?: { message?: string };
          }[];
        }>("/me/calendar/getSchedule", {
          method: "POST",
          headers: { Prefer: 'outlook.timezone="UTC"' },
          body: {
            schedules: chunk,
            startTime: { dateTime: startIso.replace(/Z$/, ""), timeZone: "UTC" },
            endTime: { dateTime: endIso.replace(/Z$/, ""), timeZone: "UTC" },
            availabilityViewInterval: 30,
          },
        });
        for (const s of r.value ?? []) {
          const wh = s.workingHours;
          out.push({
            email: s.scheduleId.toLowerCase(),
            busy: (s.scheduleItems ?? [])
              .filter((it) => (it.status ?? "busy").toLowerCase() !== "free")
              .map((it) => ({ start: utcIso(it.start.dateTime), end: utcIso(it.end.dateTime) })),
            workingHours:
              wh?.startTime && wh.endTime
                ? { start: wh.startTime.slice(0, 5), end: wh.endTime.slice(0, 5), timeZone: wh.timeZone?.name ?? "UTC" }
                : undefined,
          });
        }
      }
      return out;
    },

    async listEvents(startIso, endIso) {
      // calendarView expands recurring series. Calendars.ReadBasic is the least-privileged delegated scope
      // Microsoft lists for it; it omits body and attachments. If attendees come back empty in a tenant,
      // switch the scope to Calendars.Read (see docs/SECURITY.md).
      type GEvent = {
        id: string;
        subject?: string;
        start: { dateTime: string };
        end: { dateTime: string };
        isCancelled?: boolean;
        organizer?: GAddress;
        attendees?: (GAddress & { type?: string })[];
      };
      const out: CalendarEvent[] = [];
      const q = [
        `startDateTime=${encodeURIComponent(startIso)}`,
        `endDateTime=${encodeURIComponent(endIso)}`,
        "$select=id,subject,start,end,isCancelled,organizer,attendees",
        "$orderby=start/dateTime",
        "$top=50",
      ].join("&");
      let url: string | undefined = `/me/calendarView?${q}`;
      for (let page = 0; url; page++) {
        if (page > 100) throw new GraphError(500, "tooManyPages", "calendarView paging did not terminate");
        const body: { value?: GEvent[]; "@odata.nextLink"?: string } = await call(url, { headers: { Prefer: 'outlook.timezone="UTC"' } });
        for (const e of body.value ?? []) {
          out.push({
            id: e.id,
            subject: e.subject ?? "",
            start: utcIso(e.start.dateTime),
            end: utcIso(e.end.dateTime),
            isCancelled: e.isCancelled || undefined,
            organizer: addr(e.organizer) ?? undefined,
            attendees: (e.attendees ?? [])
              .map((a): CalendarAttendee | null => {
                const x = addr(a);
                return x ? { ...x, address: x.address.toLowerCase(), type: a.type === "optional" || a.type === "resource" ? a.type : "required" } : null;
              })
              .filter((x): x is CalendarAttendee => !!x),
          });
        }
        url = body["@odata.nextLink"];
      }
      return out;
    },

    async searchDirectory(query) {
      const q = query.replace(/["\\]/g, " ").trim().slice(0, 100);
      if (q.length < 2) return [];
      const params = [
        `$search=${encodeURIComponent(`"displayName:${q}" OR "mail:${q}"`)}`,
        "$select=id,displayName,mail,userPrincipalName,jobTitle",
        "$top=15",
      ].join("&");
      const r = await call<{ value?: { id: string; displayName?: string; mail?: string | null; userPrincipalName?: string; jobTitle?: string | null }[] }>(
        `/users?${params}`,
        { headers: { ConsistencyLevel: "eventual" } },
      );
      return (r.value ?? [])
        .map(
          (u): DirectoryPerson => ({
            id: u.id,
            displayName: u.displayName ?? "",
            email: (u.mail || u.userPrincipalName || "").toLowerCase(),
            jobTitle: u.jobTitle ?? undefined,
          }),
        )
        .filter((p) => p.email);
    },
  };
}

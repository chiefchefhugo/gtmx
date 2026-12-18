/**
 * Microsoft 365 boundary. `graph.ts` implements it on Microsoft Graph (fetch, OAuth in `oauth.ts`,
 * delegated Mail.Read, Calendars.ReadBasic, User.ReadBasic.All, offline_access)
 * selected with GTMX_M365_MODE=graph after IT approval. Default `stub` serves fake data.
 * Shapes follow the Graph fields the intelligence spec keeps.
 */
export type MailAddress = { name?: string; address: string };

export type MailMessage = {
  id: string;
  internetMessageId: string;
  conversationId: string;
  from: MailAddress;
  toRecipients: MailAddress[];
  ccRecipients: MailAddress[];
  sentDateTime: string; // ISO
  subject: string;
  /** New text only, without quoted history (Graph uniqueBody). */
  uniqueBody: string;
  /** stream: inbound. "html" when uniqueBody is raw HTML (Graph mode); the ingest sanitiser turns it into visible text. */
  uniqueBodyType?: "html" | "text";
  bodyPreview: string;
  inReplyTo?: string;
  isAutoReply?: boolean;
};

export type MailDelta = { messages: MailMessage[]; deltaLink: string };

export type BusyInterval = { start: string; end: string };
export type Schedule = { email: string; busy: BusyInterval[]; workingHours?: { start: string; end: string; timeZone: string } };

export type DirectoryPerson = { id: string; displayName: string; email: string; jobTitle?: string };

// calls stream: calendar events (read-only, Calendars.ReadBasic)
export type CalendarAttendee = { name?: string; address: string; type?: "required" | "optional" | "resource" };
export type CalendarEvent = {
  /** Stable per occurrence; the sync is idempotent on it. */
  id: string;
  subject: string;
  start: string; // ISO UTC
  end: string; // ISO UTC
  isCancelled?: boolean;
  organizer?: MailAddress;
  attendees: CalendarAttendee[];
};

export interface M365Provider {
  readonly mode: "stub" | "graph";
  /** The signed-in user's own address and tenant domains (internal mail is never prospect activity). */
  me(): Promise<{ email: string; name: string; tenantDomains: string[] }>;
  /** Changes in Inbox / Sent Items since the stored delta link (null = initial sync window). */
  mailDelta(folder: "inbox" | "sentitems", deltaLink: string | null): Promise<MailDelta>;
  getSchedule(emails: string[], startIso: string, endIso: string): Promise<Schedule[]>;
  searchDirectory(query: string): Promise<DirectoryPerson[]>;
  /** Calendar events overlapping [startIso, endIso) (calendarView, recurring series expanded). */
  listEvents(startIso: string, endIso: string): Promise<CalendarEvent[]>;
}

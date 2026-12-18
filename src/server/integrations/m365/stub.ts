import type { M365Provider, MailMessage, Schedule } from "./types";

/**
 * Fake Microsoft 365 for development. Never touches a real mailbox.
 * Messages can be injected with `stubMailbox.push()` (tests, demo scripts).
 */
export const stubMailbox: { inbox: MailMessage[]; sentitems: MailMessage[] } = { inbox: [], sentitems: [] };

const ME = { email: "test.user@gtmx.example", name: "Test User", tenantDomains: ["gtmx.example"] };

const DIRECTORY = [
  { id: "u1", displayName: "Eero Vainio", email: "eero.vainio@gtmx.example", jobTitle: "Account Executive" },
  { id: "u2", displayName: "Liisa Koskela", email: "liisa.koskela@gtmx.example", jobTitle: "Account Executive" },
  { id: "u3", displayName: "Mika Hautala", email: "mika.hautala@gtmx.example", jobTitle: "Senior Account Executive" },
  { id: "u4", displayName: "Noora Pesonen", email: "noora.pesonen@gtmx.example", jobTitle: "Solution Consultant" },
];

/** Deterministic pseudo-random busy blocks per person and day. */
function fakeBusy(email: string, startIso: string, endIso: string): Schedule {
  const busy: { start: string; end: string }[] = [];
  let h = [...email].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const start = new Date(startIso);
  const end = new Date(endIso);
  for (let d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate())); d < end; d = new Date(d.getTime() + 86_400_000)) {
    const dow = d.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    for (let k = 0; k < 3; k++) {
      h = (h * 1103515245 + 12345) >>> 0;
      const hour = 7 + (h % 9); // 07..15 UTC (09..17 Helsinki in winter)
      const len = 30 * (1 + ((h >> 8) % 3));
      const s = new Date(d.getTime() + hour * 3_600_000);
      busy.push({ start: s.toISOString(), end: new Date(s.getTime() + len * 60_000).toISOString() });
    }
  }
  return { email, busy, workingHours: { start: "09:00", end: "17:00", timeZone: "Europe/Helsinki" } };
}

export const stubM365: M365Provider = {
  mode: "stub",
  async me() {
    return ME;
  },
  async mailDelta(folder, deltaLink) {
    const all = stubMailbox[folder];
    const from = deltaLink ? Number(deltaLink.split(":").pop()) : 0;
    return { messages: all.slice(from), deltaLink: `stub:${folder}:${all.length}` };
  },
  async getSchedule(emails, startIso, endIso) {
    return emails.map((e) => fakeBusy(e.toLowerCase(), startIso, endIso));
  },
  async searchDirectory(query) {
    const q = query.toLowerCase();
    return DIRECTORY.filter((p) => p.displayName.toLowerCase().includes(q) || p.email.includes(q));
  },
};

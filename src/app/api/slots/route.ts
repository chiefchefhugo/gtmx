import { z } from "zod";
import { json, parseJson, route } from "@/server/http";
import { getM365 } from "@/server/integrations/m365";
import { findSlots, formatSlot } from "@/server/mail/slots";

export const dynamic = "force-dynamic";

/** Free meeting slots across the user and chosen colleagues, labelled for pasting into a reply. */
export const POST = route(async (req) => {
  const b = await parseJson(
    req,
    z.object({
      emails: z.array(z.email()).min(1).max(10),
      from: z.iso.datetime().optional(),
      days: z.number().int().min(1).max(30).default(10),
      durationMin: z.number().int().min(15).max(180).default(30),
      timeZone: z.string().default("Europe/Helsinki"),
      language: z.enum(["en", "fi"]).default("en"),
      max: z.number().int().min(1).max(6).default(3),
    }),
  );
  const m365 = getM365();
  const from = b.from ? new Date(b.from) : new Date();
  const to = new Date(from.getTime() + b.days * 86_400_000);
  const me = await m365.me();
  const schedules = await m365.getSchedule([me.email, ...b.emails], from.toISOString(), to.toISOString());
  const slots = findSlots(schedules, from, to, { durationMin: b.durationMin, timeZone: b.timeZone, maxSlots: b.max });
  const locale = b.language === "fi" ? "fi-FI" : "en-GB";
  return json({
    mode: m365.mode,
    slots: slots.map((s) => ({ start: s.start.toISOString(), end: s.end.toISOString(), label: formatSlot(s.start, b.timeZone, locale) })),
  });
});

import { z } from "zod";
import { DRIVER_CATEGORIES } from "@/server/drivers/constants";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const list = (max = 60) => z.array(z.string().trim().min(1).max(200)).max(max).default([]);
const opt = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);

export const DriverFields = z.object({
  name: z.string().trim().min(1).max(200),
  category: z.enum(DRIVER_CATEGORIES).default("other"),
  categoryLabel: opt(60),
  description: opt(2000),
  countries: z.array(z.string().trim().toUpperCase().length(2)).max(80).default([]),
  industries: list(),
  sizeBands: list(12),
  date: isoDate.nullish().transform((v) => v || null),
  phase: opt(500),
  sourceUrl: z.url().max(500).nullish().or(z.literal("")).transform((v) => v || null),
  lastChecked: isoDate.nullish().transform((v) => v || null),
  confidence: z.enum(["confirmed", "to_confirm"]).default("confirmed"),
  active: z.boolean().optional(),
});

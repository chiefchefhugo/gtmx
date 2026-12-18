import { z } from "zod";

const list = (max = 50) => z.array(z.string().trim().min(1).max(500)).max(max).default([]);

export const ProductFields = z.object({
  name: z.string().trim().min(1).max(200),
  oneLiner: z.string().trim().min(1).max(500),
  whoItFits: z.string().trim().max(1000).nullish().transform((v) => v || null),
  industries: list(),
  sizeBands: list(12),
  countries: z.array(z.string().trim().toUpperCase().length(2)).max(60).default([]),
  pains: list(),
  proofPoints: list(),
  objections: z.array(z.object({ objection: z.string().trim().min(1).max(500), answer: z.string().trim().min(1).max(2000) })).max(50).default([]),
  links: z.array(z.url().max(500)).max(20).default([]),
  pricingNotes: z.string().trim().max(1000).nullish().transform((v) => v || null),
  driverIds: z.array(z.uuid()).max(100).default([]),
});

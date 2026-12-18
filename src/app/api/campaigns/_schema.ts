import { z } from "zod";

const list = z.array(z.string().trim().min(1).max(80)).max(40).optional();

/** Audience: a business driver, or a custom filter (the Accounts ledger fields). */
export const Spec = z
  .object({
    driverId: z.uuid().nullish(),
    filter: z
      .object({
        countries: list,
        industries: list,
        sizeBands: list,
        ownerIds: z.array(z.uuid()).max(20).optional(),
        statuses: z.array(z.enum(["prospect", "engaged"])).max(2).optional(),
        starred: z.boolean().optional(),
      })
      .nullish(),
  })
  .refine((v) => v.driverId || v.filter, { message: "driverId or filter is required" });

export const CreateBody = z.object({
  spec: Spec,
  name: z.string().trim().max(120).nullish(),
  angle: z.string().max(40).nullish(),
  steer: z.string().max(1000).nullish(),
  overrides: z.record(z.uuid(), z.boolean()).optional(),
});

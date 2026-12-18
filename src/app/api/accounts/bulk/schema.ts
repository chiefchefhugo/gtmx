import { z } from "zod";
import * as S from "@/server/db/schema";

export const MAX_BULK = 500;

/** PATCH body: up to 500 account ids and at least one field to change. */
export const BulkBody = z.object({
  ids: z.array(z.uuid()).min(1).max(MAX_BULK),
  patch: z
    .object({
      starred: z.boolean().optional(),
      ownerId: z.uuid().nullable().optional(),
      status: z.enum(S.accountStatus.enumValues).optional(),
    })
    .strict()
    .refine((p) => Object.values(p).some((v) => v !== undefined), "patch needs at least one field"),
});

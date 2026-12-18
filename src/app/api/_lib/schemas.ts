import { z } from "zod";
import * as S from "@/server/db/schema";

export const OppFields = {
  contactId: z.uuid().nullish(),
  ownerId: z.uuid().nullish(),
  stage: z.enum(S.stage.enumValues),
  meetingAt: z.coerce.date().nullish(),
  productId: z.uuid().nullish(),
  sizeEstimate: z.union([z.number().min(0), z.string().regex(/^\d+(\.\d+)?$/)]).transform(String).nullish(),
  currency: z.string().trim().length(3).toUpperCase().nullish(),
  nextStep: z.string().trim().max(500).nullish(),
  closedReason: z.string().trim().max(300).nullish(),
};

export const TeammateFields = {
  name: z.string().trim().min(1).max(200),
  email: z.email().max(320),
  role: z.string().trim().max(200).nullish(),
  isMe: z.boolean(),
  isKeyPerson: z.boolean(),
  calendarAccess: z.boolean(),
};

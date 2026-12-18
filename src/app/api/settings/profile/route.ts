import { getDb } from "@/server/db/client";
import { json, parseJson, route } from "@/server/http";
import { requireSession } from "@/server/auth/request";
import { getProfile, ProfileSchema, saveProfile } from "@/server/auth/profile";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  await requireSession();
  return json(await getProfile(await getDb()));
});

export const PUT = route(async (req) => {
  await requireSession();
  const p = await parseJson(req, ProfileSchema);
  return json(await saveProfile(await getDb(), p));
});

import { getDb } from "@/server/db/client";
import { HttpError, json, parseJson, requireUuid, route, type IdCtx } from "@/server/http";
import { deleteDriver, getDriver, updateDriver } from "@/server/drivers/store";
import { DriverFields } from "../_schema";

export const dynamic = "force-dynamic";

export const GET = route<IdCtx>(async (_req, { params }) => {
  const d = await getDriver(await getDb(), requireUuid((await params).id));
  if (!d) throw new HttpError(404, "Driver not found");
  return json(d);
});
export const PUT = route<IdCtx>(async (req, { params }) => json(await updateDriver(await getDb(), requireUuid((await params).id), await parseJson(req, DriverFields))));
export const DELETE = route<IdCtx>(async (_req, { params }) => {
  await deleteDriver(await getDb(), requireUuid((await params).id));
  return json({ ok: true });
});

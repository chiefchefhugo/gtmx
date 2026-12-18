import { getDb } from "@/server/db/client";
import { HttpError, json, parseJson, requireUuid, route, type IdCtx } from "@/server/http";
import { deleteProduct, getProduct, updateProduct } from "@/server/library/products";
import { ProductFields } from "../_schema";

export const dynamic = "force-dynamic";

export const GET = route<IdCtx>(async (_req, { params }) => {
  const p = await getProduct(await getDb(), requireUuid((await params).id));
  if (!p) throw new HttpError(404, "Product not found");
  return json(p);
});
export const PUT = route<IdCtx>(async (req, { params }) => json(await updateProduct(await getDb(), requireUuid((await params).id), await parseJson(req, ProductFields))));
export const DELETE = route<IdCtx>(async (_req, { params }) => {
  await deleteProduct(await getDb(), requireUuid((await params).id));
  return json({ ok: true });
});

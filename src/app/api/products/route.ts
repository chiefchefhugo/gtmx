import { z } from "zod";
import { getDb } from "@/server/db/client";
import { json, parseJson, route } from "@/server/http";
import { createProduct, listProducts } from "@/server/library/products";
import { ProductFields } from "./_schema";

export const dynamic = "force-dynamic";

export const GET = route(async () => json({ items: await listProducts(await getDb()) }));
export const POST = route(async (req) => json(await createProduct(await getDb(), await parseJson(req, ProductFields)), { status: 201 }));

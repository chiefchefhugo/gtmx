import { count, desc, eq } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import { HttpError } from "../http";
import type { ProductInput } from "./import";

export type Product = typeof S.products.$inferSelect;

export async function listProducts(db: Db): Promise<Product[]> {
  await seedExamplesIfEmpty(db);
  const rows = await db.select().from(S.products).orderBy(S.products.isExample, desc(S.products.updatedAt));
  return rows;
}

export const getProduct = async (db: Db, id: string) => (await db.select().from(S.products).where(eq(S.products.id, id)))[0] ?? null;

/** Imports carry no driver links, so an import never clears the links set in the editor. */
const values = ({ driverIds, ...p }: ProductInput) => ({ ...p, ...(driverIds ? { driverIds } : {}), triggers: [] as string[] });

export async function createProduct(db: Db, p: ProductInput): Promise<Product> {
  // The first real product retires the placeholders.
  const [row] = await db.insert(S.products).values({ ...values(p), isExample: false }).returning();
  await db.delete(S.products).where(eq(S.products.isExample, true));
  return row;
}

export async function updateProduct(db: Db, id: string, p: ProductInput): Promise<Product> {
  const { triggers: _t, ...set } = values(p);
  const [row] = await db.update(S.products).set({ ...set, isExample: false, updatedAt: new Date() }).where(eq(S.products.id, id)).returning();
  if (!row) throw new HttpError(404, "Product not found");
  return row;
}

export async function deleteProduct(db: Db, id: string): Promise<void> {
  const res = await db.delete(S.products).where(eq(S.products.id, id)).returning({ id: S.products.id });
  if (!res.length) throw new HttpError(404, "Product not found");
}

export async function importProducts(db: Db, items: ProductInput[]): Promise<{ created: number; updated: number }> {
  let created = 0;
  let updated = 0;
  const existing = await db.select().from(S.products);
  for (const p of items) {
    const hit = existing.find((e) => !e.isExample && e.name.toLowerCase() === p.name.toLowerCase());
    if (hit) {
      await updateProduct(db, hit.id, p);
      updated++;
    } else {
      await createProduct(db, p);
      created++;
    }
  }
  return { created, updated };
}

export const EXAMPLES: ProductInput[] = [
  {
    name: "Example: Invoice Intake Automation",
    oneLiner: "Example only. Reads supplier invoices and posts them to the ERP without keying.",
    whoItFits: "Finance teams with high supplier invoice volume",
    industries: ["Logistics", "Manufacturing"],
    sizeBands: ["250-999", "1000-4999"],
    countries: ["FI", "SE"],
    pains: ["Manual invoice keying", "Late month-end close"],
    proofPoints: ["Example: a fictional logistics group cut AP keying by 70%"],
    objections: [{ objection: "We already have an incumbent vendor", answer: "Example answer: it sits on top of the ERP, so nothing is replaced." }],
    links: [],
    pricingNotes: null,
  },
  {
    name: "Example: Compliance Readiness Check",
    oneLiner: "Example only. A four-week review of where a group falls short of an upcoming regulation deadline.",
    whoItFits: "Groups with entities in countries where new rules take effect",
    industries: ["Retail", "Wholesale"],
    sizeBands: ["1000-4999", "5000+"],
    countries: ["DE", "FR", "PL"],
    pains: ["Unclear regulation deadlines", "Entities in several countries"],
    proofPoints: ["Example: a fictional retail group found three unready entities in week two"],
    objections: [{ objection: "The timing is not right, next year", answer: "Example answer: the first deadline is fixed, and the review takes four weeks." }],
    links: [],
    pricingNotes: null,
  },
  {
    name: "Example: Peppol Connectivity",
    oneLiner: "Example only. One certified connection to send and receive invoices across Peppol countries.",
    whoItFits: "Mid-size companies that trade with public bodies",
    industries: ["Professional services", "Software"],
    sizeBands: ["50-249", "250-999"],
    countries: ["FI", "BE", "NL"],
    pains: ["Customers demand Peppol", "Many separate invoice formats"],
    proofPoints: ["Example: a fictional agency was live in nine days"],
    objections: [{ objection: "It is too expensive for our budget", answer: "Example answer: pricing is per document, with no setup fee." }],
    links: [],
    pricingNotes: null,
  },
];

export async function seedExamplesIfEmpty(db: Db): Promise<boolean> {
  const [{ n }] = await db.select({ n: count() }).from(S.products);
  if (n > 0) return false;
  await db.insert(S.products).values(EXAMPLES.map((e) => ({ ...values(e), isExample: true })));
  return true;
}

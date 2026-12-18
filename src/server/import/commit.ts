import { eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/create";
import * as S from "../db/schema";
import {
  FREEMAIL,
  nameKey,
  normalizeCountry,
  normalizeDomain,
  normalizeEmail,
  parseCountryList,
  parseInteger,
  seniorityFromTitle,
  sizeBandFor,
  splitName,
  splitTags,
  websiteUrl,
} from "../lib/normalize";
import { EXTRA, IGNORE, fieldsFor, type ImportKind } from "./mapping";
import type { ImportResult } from "@/lib/types";

type Row = Record<string, string>;
type Mapping = Record<string, string>; // header -> field key | "" | "extra"
type Err = { row: number; message: string };

const CHUNK = 500;
const ACCOUNT_STATUSES = new Set(["prospect", "engaged", "customer", "paused", "disqualified"]);
const LANGS: Record<string, "en" | "fi" | "sv" | "other"> = {
  en: "en", english: "en", englanti: "en",
  fi: "fi", finnish: "fi", suomi: "fi",
  sv: "sv", swedish: "sv", ruotsi: "sv", svenska: "sv",
};

/** Pull mapped values from a row: field -> value, plus the unmapped columns kept as extra. */
function project(row: Row, mapping: Mapping) {
  const v: Record<string, string> = {};
  const extra: Record<string, string> = {};
  for (const [header, value] of Object.entries(row)) {
    const key = mapping[header] ?? EXTRA;
    if (!value) continue;
    if (key === IGNORE) continue;
    if (key === EXTRA) extra[header] = value;
    else if (!v[key]) v[key] = value;
  }
  return { v, extra };
}

function validateMapping(kind: ImportKind, mapping: Mapping) {
  const keys = new Set(fieldsFor(kind).map((f) => f.key));
  for (const [h, k] of Object.entries(mapping)) {
    if (k !== IGNORE && k !== EXTRA && !keys.has(k)) throw new Error(`Unknown target field "${k}" for column "${h}".`);
  }
  const used = Object.values(mapping);
  if (kind === "accounts" && !used.includes("name")) throw new Error("Map a column to Company name.");
  if (kind === "contacts" && !used.includes("email") && !used.includes("fullName") && !(used.includes("firstName") && used.includes("lastName"))) {
    throw new Error("Map a column to Email or to a name.");
  }
}

/** In-memory index of existing accounts so thousands of rows match without per-row queries. */
async function loadAccountIndex(db: Db) {
  const rows = await db
    .select({ id: S.accounts.id, nameKey: S.accounts.nameKey, domains: S.accounts.domains, businessId: S.accounts.businessId })
    .from(S.accounts);
  const byDomain = new Map<string, string>();
  const byBid = new Map<string, string>();
  const byName = new Map<string, string | null>(); // null = ambiguous
  const domainsOf = new Map<string, string[]>();
  for (const r of rows) {
    domainsOf.set(r.id, r.domains);
    for (const d of r.domains) byDomain.set(d, r.id);
    if (r.businessId) byBid.set(r.businessId, r.id);
    byName.set(r.nameKey, byName.has(r.nameKey) ? null : r.id);
  }
  return { byDomain, byBid, byName, domainsOf };
}

async function loadOwners(db: Db) {
  const rows = await db.select({ id: S.teammates.id, name: S.teammates.name, email: S.teammates.email }).from(S.teammates);
  const m = new Map<string, string>();
  for (const r of rows) {
    m.set(r.email.toLowerCase(), r.id);
    m.set(r.name.toLowerCase(), r.id);
  }
  return m;
}

const BID = /^(\d{7})-?(\d)$/;
function normalizeBusinessId(s: string | undefined): string | null {
  if (!s) return null;
  const m = s.replace(/\s/g, "").replace(/^FI/i, "").match(BID);
  return m ? `${m[1]}-${m[2]}` : s.trim() || null;
}

type AccountDraft = {
  id?: string;
  name: string;
  nameKey: string;
  domains: string[];
  website: string | null;
  businessId: string | null;
  industry: string | null;
  employeeCount: number | null;
  sizeBand: string | null;
  revenueBand: string | null;
  hqCountry: string | null;
  description: string | null;
  ownerId: string | null;
  status: (typeof S.accounts.$inferInsert)["status"];
  tags: string[];
  notes: string | null;
  extra: Record<string, string>;
  countries: string[];
};

function accountFromRow(v: Record<string, string>, extra: Record<string, string>, owners: Map<string, string>): AccountDraft | string {
  const name = v.name?.trim();
  if (!name) return "Missing company name";
  const domain = normalizeDomain(v.website);
  const employees = parseInteger(v.employeeCount);
  const bandLike = v.employeeCount && /^\s*\d[\d\s]*\s*[-–]\s*\d[\d\s]*\s*$|^\s*\d+\s*\+\s*$|^<\s*\d+$/.test(v.employeeCount);
  const status = v.status?.toLowerCase().trim();
  return {
    name,
    nameKey: nameKey(name),
    domains: domain ? [domain] : [],
    website: v.website ? (v.website.startsWith("http") ? v.website : websiteUrl(domain)) : null,
    businessId: normalizeBusinessId(v.businessId),
    industry: v.industry || null,
    employeeCount: bandLike ? null : employees,
    sizeBand: bandLike ? v.employeeCount.replace(/\s/g, "").replace("–", "-") : sizeBandFor(employees),
    revenueBand: v.revenueBand || null,
    hqCountry: normalizeCountry(v.hqCountry),
    description: v.description || null,
    ownerId: v.owner ? (owners.get(v.owner.trim().toLowerCase()) ?? null) : null,
    status: status && ACCOUNT_STATUSES.has(status) ? (status as AccountDraft["status"]) : "prospect",
    tags: splitTags(v.tags),
    notes: v.notes || null,
    extra,
    countries: parseCountryList(v.countries),
  };
}

/** Fill only what is empty on the existing record; union lists. Never overwrite what the user curated. */
function mergeInto(a: AccountDraft, b: AccountDraft): AccountDraft {
  const pick = <K extends keyof AccountDraft>(k: K) => (a[k] ?? b[k]) as AccountDraft[K];
  return {
    ...a,
    domains: [...new Set([...a.domains, ...b.domains])],
    website: pick("website"),
    businessId: pick("businessId"),
    industry: pick("industry"),
    employeeCount: pick("employeeCount"),
    sizeBand: pick("sizeBand"),
    revenueBand: pick("revenueBand"),
    hqCountry: pick("hqCountry"),
    description: pick("description"),
    ownerId: pick("ownerId"),
    tags: [...new Set([...a.tags, ...b.tags])],
    notes: a.notes && b.notes && a.notes !== b.notes ? `${a.notes}\n${b.notes}` : pick("notes"),
    extra: { ...b.extra, ...a.extra },
    countries: [...new Set([...a.countries, ...b.countries])],
  };
}

async function startJob(db: Db, kind: ImportKind, filename: string, mapping: Mapping, totalRows: number) {
  const [job] = await db
    .insert(S.importJobs)
    .values({ kind, filename, mapping, totalRows, status: "running" })
    .returning({ id: S.importJobs.id });
  return job.id;
}

async function finishJob(db: Db, id: string, r: Omit<ImportResult, "jobId" | "totalRows">, failed = false) {
  await db
    .update(S.importJobs)
    .set({ ...r, errors: r.errors.slice(0, 500), status: failed ? "failed" : "done", finishedAt: new Date() })
    .where(eq(S.importJobs.id, id));
}

// ---------------------------------------------------------------- accounts

export async function importAccounts(db: Db, rows: Row[], mapping: Mapping, filename: string): Promise<ImportResult> {
  validateMapping("accounts", mapping);
  const jobId = await startJob(db, "accounts", filename, mapping, rows.length);
  const errors: Err[] = [];
  let skipped = 0;
  try {
    const [index, owners] = await Promise.all([loadAccountIndex(db), loadOwners(db)]);

    // 1. Parse rows and de-duplicate inside the file (domain > business ID > name).
    const drafts: AccountDraft[] = [];
    const fileKey = new Map<string, number>();
    rows.forEach((row, i) => {
      const { v, extra } = project(row, mapping);
      const d = accountFromRow(v, extra, owners);
      if (typeof d === "string") {
        errors.push({ row: i + 2, message: d });
        skipped++;
        return;
      }
      const keys = [...d.domains.map((x) => `d:${x}`), d.businessId ? `b:${d.businessId}` : null, `n:${d.nameKey}`].filter(Boolean) as string[];
      const hit = keys.map((k) => fileKey.get(k)).find((x) => x !== undefined);
      if (hit !== undefined) {
        drafts[hit] = mergeInto(drafts[hit], d);
        for (const k of keys) fileKey.set(k, hit);
        skipped++;
        return;
      }
      drafts.push(d);
      for (const k of keys) fileKey.set(k, drafts.length - 1);
    });

    // 2. Match against the database. A name match only counts when neither side has a conflicting domain.
    const nameMatch = (d: AccountDraft) => {
      const id = index.byName.get(d.nameKey);
      if (!id) return undefined;
      const known = index.domainsOf.get(id) ?? [];
      return d.domains.length === 0 || known.length === 0 ? id : undefined;
    };
    const matchedIds = new Map<number, string>();
    drafts.forEach((d, i) => {
      const id =
        d.domains.map((x) => index.byDomain.get(x)).find(Boolean) ??
        (d.businessId ? index.byBid.get(d.businessId) : undefined) ??
        nameMatch(d);
      if (id) matchedIds.set(i, id);
    });

    // 3. Updates: merge into existing rows (fill blanks only).
    const existingIds = [...new Set(matchedIds.values())];
    const existing = new Map<string, typeof S.accounts.$inferSelect>();
    for (let i = 0; i < existingIds.length; i += CHUNK) {
      const part = await db.select().from(S.accounts).where(inArray(S.accounts.id, existingIds.slice(i, i + CHUNK)));
      for (const r of part) existing.set(r.id, r);
    }
    let updated = 0;
    const locationRows: (typeof S.accountLocations.$inferInsert)[] = [];
    for (const [i, id] of matchedIds) {
      const cur = existing.get(id)!;
      const curDraft: AccountDraft = {
        ...cur,
        countries: [],
        notes: cur.notes,
        extra: cur.extra,
      };
      const m = mergeInto(curDraft, drafts[i]);
      await db
        .update(S.accounts)
        .set({
          domains: m.domains,
          website: m.website,
          businessId: m.businessId,
          industry: m.industry,
          employeeCount: m.employeeCount,
          sizeBand: m.sizeBand,
          revenueBand: m.revenueBand,
          hqCountry: m.hqCountry,
          description: m.description,
          ownerId: m.ownerId,
          tags: m.tags,
          notes: m.notes,
          extra: m.extra,
        })
        .where(eq(S.accounts.id, id));
      updated++;
      locationRows.push(...locationsFor(id, drafts[i], m.hqCountry, filename));
    }

    // 4. Inserts.
    const fresh = drafts.map((d, i) => ({ d, i })).filter(({ i }) => !matchedIds.has(i));
    for (let c = 0; c < fresh.length; c += CHUNK) {
      const part = fresh.slice(c, c + CHUNK);
      const inserted = await db
        .insert(S.accounts)
        .values(
          part.map(({ d }) => ({
            name: d.name,
            nameKey: d.nameKey,
            domains: d.domains,
            website: d.website,
            businessId: d.businessId,
            industry: d.industry,
            employeeCount: d.employeeCount,
            sizeBand: d.sizeBand,
            revenueBand: d.revenueBand,
            hqCountry: d.hqCountry,
            description: d.description,
            ownerId: d.ownerId,
            status: d.status,
            tags: d.tags,
            notes: d.notes,
            extra: d.extra,
            source: `import:${filename}`,
          })),
        )
        .returning({ id: S.accounts.id });
      inserted.forEach((r, k) => locationRows.push(...locationsFor(r.id, part[k].d, part[k].d.hqCountry, filename)));
    }

    for (let c = 0; c < locationRows.length; c += CHUNK) {
      await db.insert(S.accountLocations).values(locationRows.slice(c, c + CHUNK)).onConflictDoNothing();
    }

    const result = { inserted: fresh.length, updated, skipped, errors };
    await finishJob(db, jobId, result);
    return { jobId, totalRows: rows.length, ...result };
  } catch (e) {
    await finishJob(db, jobId, { inserted: 0, updated: 0, skipped, errors: [...errors, { row: 0, message: (e as Error).message }] }, true);
    throw e;
  }
}

function locationsFor(accountId: string, d: AccountDraft, hq: string | null, filename: string) {
  const out: (typeof S.accountLocations.$inferInsert)[] = [];
  if (hq) out.push({ accountId, country: hq, type: "hq", source: `import:${filename}` });
  for (const c of d.countries) if (c !== hq) out.push({ accountId, country: c, type: "subsidiary", source: `import:${filename}` });
  return out;
}

// ---------------------------------------------------------------- contacts

export async function importContacts(db: Db, rows: Row[], mapping: Mapping, filename: string): Promise<ImportResult> {
  validateMapping("contacts", mapping);
  const jobId = await startJob(db, "contacts", filename, mapping, rows.length);
  const errors: Err[] = [];
  let skipped = 0;
  let inserted = 0;
  let updated = 0;
  try {
    const index = await loadAccountIndex(db);
    const newAccounts = new Map<string, string>(); // "d:domain" / "n:nameKey" -> id, created during this import
    let accountsCreated = 0;

    type C = typeof S.contacts.$inferInsert;
    const byEmail = new Map<string, C>();
    const noEmail: C[] = [];

    for (const [i, row] of rows.entries()) {
      const { v, extra } = project(row, mapping);
      const email = normalizeEmail(v.email);
      if (v.email && !email) {
        errors.push({ row: i + 2, message: `Invalid email "${v.email}"` });
      }
      const split = v.fullName ? splitName(v.fullName) : { firstName: null, lastName: null };
      const firstName = v.firstName || split.firstName;
      const lastName = v.lastName || split.lastName;
      const fullName = (v.fullName || [firstName, lastName].filter(Boolean).join(" ")).trim();
      if (!fullName && !email) {
        errors.push({ row: i + 2, message: "No name or email" });
        skipped++;
        continue;
      }

      // Resolve account: explicit domain, then company name, then email domain.
      const domain = normalizeDomain(v.companyDomain) ?? (email && !FREEMAIL.has(email.split("@")[1]) ? email.split("@")[1] : null);
      const companyKey = v.company ? nameKey(v.company) : null;
      let accountId: string | null =
        (domain ? (index.byDomain.get(domain) ?? newAccounts.get(`d:${domain}`)) : undefined) ??
        (companyKey ? (index.byName.get(companyKey) ?? newAccounts.get(`n:${companyKey}`)) : undefined) ??
        null;
      if (!accountId && v.company) {
        const [acc] = await db
          .insert(S.accounts)
          .values({
            name: v.company.trim(),
            nameKey: companyKey!,
            domains: domain ? [domain] : [],
            website: websiteUrl(domain),
            source: `import:${filename}`,
          })
          .returning({ id: S.accounts.id });
        accountId = acc.id;
        accountsCreated++;
        if (domain) newAccounts.set(`d:${domain}`, acc.id);
        newAccounts.set(`n:${companyKey}`, acc.id);
      }

      const lang = v.language ? LANGS[v.language.trim().toLowerCase()] ?? "other" : null;
      const started = v.startedAt && !Number.isNaN(Date.parse(v.startedAt)) ? new Date(v.startedAt).toISOString().slice(0, 10) : null;
      const c: C = {
        accountId,
        firstName,
        lastName,
        fullName: fullName || email!,
        title: v.title || null,
        function: v.function || null,
        seniority: seniorityFromTitle(v.title),
        email,
        phone: v.phone || null,
        linkedinUrl: v.linkedinUrl || null,
        startedAt: started,
        language: lang,
        extra,
        source: `import:${filename}`,
      };
      if (email) {
        const prev = byEmail.get(email);
        if (prev) {
          // Duplicate in the file: keep the first row, fill its blanks from this one.
          skipped++;
          for (const [k, x] of Object.entries(c)) if ((prev as Record<string, unknown>)[k] == null && x != null) (prev as Record<string, unknown>)[k] = x;
        } else byEmail.set(email, c);
      } else noEmail.push(c);
    }

    // Upsert by email: fill blanks on existing contacts, insert the rest.
    const emails = [...byEmail.keys()];
    const existing = new Map<string, typeof S.contacts.$inferSelect>();
    for (let c = 0; c < emails.length; c += CHUNK) {
      const part = await db.select().from(S.contacts).where(inArray(S.contacts.email, emails.slice(c, c + CHUNK)));
      for (const r of part) existing.set(r.email!, r);
    }
    const toInsert: C[] = [...noEmail];
    for (const [email, c] of byEmail) {
      const cur = existing.get(email);
      if (!cur) {
        toInsert.push(c);
        continue;
      }
      const patch: Partial<C> = {};
      for (const k of ["accountId", "firstName", "lastName", "title", "function", "seniority", "phone", "linkedinUrl", "startedAt", "language"] as const) {
        if (cur[k] == null && c[k] != null) (patch as Record<string, unknown>)[k] = c[k];
      }
      // A new title for a known person is news (job change); record it but keep history in extra.
      if (cur.title && c.title && cur.title !== c.title) {
        patch.title = c.title;
        patch.extra = { ...cur.extra, previousTitle: cur.title };
      }
      if (Object.keys(patch).length) {
        await db.update(S.contacts).set(patch).where(eq(S.contacts.id, cur.id));
      }
      updated++;
    }
    for (let c = 0; c < toInsert.length; c += CHUNK) {
      await db.insert(S.contacts).values(toInsert.slice(c, c + CHUNK));
    }
    inserted = toInsert.length;

    const result = { inserted, updated, skipped, errors };
    await finishJob(db, jobId, result);
    return { jobId, totalRows: rows.length, ...result, accountsCreated };
  } catch (e) {
    await finishJob(db, jobId, { inserted, updated, skipped, errors: [...errors, { row: 0, message: (e as Error).message }] }, true);
    throw e;
  }
}

export async function runImport(db: Db, kind: ImportKind, rows: Row[], mapping: Mapping, filename: string) {
  return kind === "accounts" ? importAccounts(db, rows, mapping, filename) : importContacts(db, rows, mapping, filename);
}

/** Recent import history for the import screen. */
export async function listImportJobs(db: Db, limit = 20) {
  return db.select().from(S.importJobs).orderBy(sql`${S.importJobs.createdAt} desc`).limit(limit);
}

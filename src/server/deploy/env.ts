/**
 * Hosted-deploy settings (Vercel + Neon). Plain functions over an env object so they are unit tested.
 *
 * Hosted means a serverless host with no writable disk except /tmp: VERCEL=1 (set by Vercel itself)
 * or GTMX_HOSTED=1 (to rehearse a hosted deploy locally). Hosted deploys never use PGlite or the
 * local key file, require GTMX_SECRET, and never show the first-run "choose a passphrase" screen.
 */
export function isHosted(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.VERCEL === "1" || env.GTMX_HOSTED === "1";
}

const clean = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

/**
 * Pooled Postgres URL for the app. Neon's Vercel integration sets DATABASE_URL (pooled) and
 * DATABASE_URL_UNPOOLED, plus legacy POSTGRES_URL / POSTGRES_PRISMA_URL names.
 * An explicit PGLITE_DIR wins locally (tests and e2e), but never on a hosted deploy.
 */
export function databaseUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (clean(env.PGLITE_DIR) && !isHosted(env)) return undefined;
  return clean(env.DATABASE_URL) ?? clean(env.POSTGRES_URL) ?? clean(env.POSTGRES_PRISMA_URL);
}

/** Direct (unpooled) URL for migrations, falling back to the pooled one. */
export function migrationUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (clean(env.PGLITE_DIR) && !isHosted(env)) return undefined;
  return clean(env.DATABASE_URL_UNPOOLED) ?? clean(env.POSTGRES_URL_NON_POOLING) ?? databaseUrl(env);
}

export class DatabaseNotConnectedError extends Error {
  constructor() {
    super(
      "GTMx is deployed but no database is connected. In Vercel open the project, Storage, add Neon and connect it to this project, then redeploy.",
    );
    this.name = "DatabaseNotConnectedError";
  }
}

/** Minimum length for GTMX_SECRET (an Apple Passwords strong password is 20 characters). */
export const SECRET_MIN = 20;

/** What is wrong with the hosted configuration, in plain words (empty when fine). */
export function hostedConfigProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  const out: string[] = [];
  if (!databaseUrl(env)) out.push("No database: add Neon from the Storage tab and connect it to this project.");
  const secret = clean(env.GTMX_SECRET);
  if (!clean(env.GTMX_ENCRYPTION_KEY) && (!secret || secret.length < SECRET_MIN)) {
    out.push(`GTMX_SECRET is missing or shorter than ${SECRET_MIN} characters.`);
  }
  const pass = env.GTMX_OWNER_PASSPHRASE;
  if (pass && pass.length < 12) out.push("GTMX_OWNER_PASSPHRASE is shorter than 12 characters. Use a short sentence.");
  return out;
}

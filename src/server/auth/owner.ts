/** The single owner's credentials (one row, id "owner"). */
import { eq } from "drizzle-orm";
import type { Db } from "../db/create";
import { authOwner } from "../db/schema";
import { hashPassphrase, verifyPassphrase } from "../security/passphrase";

const ID = "owner";

export async function getOwner(db: Db) {
  const [row] = await db.select().from(authOwner).where(eq(authOwner.id, ID));
  return row ?? null;
}

export async function isSetUp(db: Db): Promise<boolean> {
  return !!(await getOwner(db))?.passphraseHash;
}

export async function setPassphrase(db: Db, passphrase: string): Promise<void> {
  const passphraseHash = await hashPassphrase(passphrase);
  await db
    .insert(authOwner)
    .values({ id: ID, passphraseHash })
    .onConflictDoUpdate({ target: authOwner.id, set: { passphraseHash } });
}

/** Constant work whether or not a passphrase exists, so timing does not reveal setup state. */
const DUMMY = "scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

export async function checkPassphrase(db: Db, passphrase: string): Promise<boolean> {
  const hash = (await getOwner(db))?.passphraseHash;
  const ok = await verifyPassphrase(passphrase, hash ?? DUMMY);
  return !!hash && ok;
}

export async function bindMicrosoft(db: Db, microsoftUserId: string | null): Promise<void> {
  await db
    .insert(authOwner)
    .values({ id: ID, microsoftUserId })
    .onConflictDoUpdate({ target: authOwner.id, set: { microsoftUserId } });
}

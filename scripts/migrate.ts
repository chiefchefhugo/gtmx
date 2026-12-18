import { createDb } from "../src/server/db/create";

async function main() {
  const db = await createDb({ migrate: true });
  await db.$close?.();
  console.log("Migrations applied.");
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);

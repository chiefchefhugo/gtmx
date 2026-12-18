import { getDb } from "@/server/db/client";
import { route } from "@/server/http";
import { requireSession } from "@/server/auth/request";
import { exportAll } from "@/server/security/data";

export const dynamic = "force-dynamic";

/** GDPR export: all data as one JSON download. */
export const GET = route(async () => {
  await requireSession();
  const data = await exportAll(await getDb());
  const day = data.exportedAt.slice(0, 10);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="gtmx-export-${day}.json"`,
      "Cache-Control": "no-store",
    },
  });
});

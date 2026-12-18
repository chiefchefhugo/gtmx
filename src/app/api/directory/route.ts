import { z } from "zod";
import { json, parseQuery, route } from "@/server/http";
import { getM365 } from "@/server/integrations/m365";

export const dynamic = "force-dynamic";

/** Search the company directory to pick key colleagues (stubbed until Microsoft 365 is connected). */
export const GET = route(async (req) => {
  const { q } = parseQuery(req.url, z.object({ q: z.string().min(2).max(100) }));
  return json(await getM365().searchDirectory(q));
});

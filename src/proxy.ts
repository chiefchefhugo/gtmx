import type { NextRequest } from "next/server";
import { gate } from "@/server/auth/gate";

/** Next 16 "proxy" (formerly middleware): the access gate. See src/server/auth/gate.ts. */
export function proxy(req: NextRequest) {
  return gate(req);
}

export const config = {
  // Build assets are excluded here; every other path (pages, API, server actions) goes through the gate.
  matcher: ["/((?!_next/static|_next/image).*)"],
};

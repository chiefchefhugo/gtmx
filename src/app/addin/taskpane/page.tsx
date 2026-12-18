import type { Metadata } from "next";
import { Taskpane } from "@/components/addin/taskpane";

export const metadata: Metadata = { title: "GTMx in Outlook", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * The Outlook add-in task pane: no app chrome, ~320px wide, read-only.
 * Public shell (no data); the data call needs the pairing token. The ?mock=<email> preview needs
 * GTMX_ADDIN_MOCK=1 (or `next dev`), so a production pane never trusts a query string.
 */
export default function TaskpanePage() {
  const mock = process.env.NODE_ENV !== "production" || process.env.GTMX_ADDIN_MOCK === "1";
  return <Taskpane allowMock={mock} />;
}

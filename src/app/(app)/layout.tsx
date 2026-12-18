import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { loadToday } from "./_data/today";

// Every screen reads live data from the local database.
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const today = await loadToday();
  const due = today.stats[0];
  const team = today.stats[1].value;
  return (
    <AppShell
      user={{ initials: "HM", name: "Hugo", meta: "London · EN / FI" }}
      badges={{ "/": { count: due.value, urgent: due.urgent }, "/team": { count: team } }}
    >
      {children}
    </AppShell>
  );
}

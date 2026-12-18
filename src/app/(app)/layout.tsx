import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { today } from "@/lib/mock/dashboard";

// TODO(back end): read user + badge counts from src/server/queries once the scaffold lands.
export default function AppLayout({ children }: { children: ReactNode }) {
  const due = today.stats[0].value;
  const team = today.team.reduce((n, t) => n + t.requests.length, 0);
  return (
    <AppShell
      user={{ initials: "HM", name: "Hugo", meta: "London · EN / FI" }}
      badges={{ "/": { count: due, urgent: true }, "/team": { count: team } }}
    >
      {children}
    </AppShell>
  );
}

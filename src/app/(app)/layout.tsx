import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { initials } from "@/components/dashboard/view";
import { getDb } from "@/server/db/client";
import { getSenderSettings } from "@/server/drafting/sender";
import { loadToday } from "./_data/today";
import { demoShell } from "@/server/onboarding/state"; // onboarding stream

// Every screen reads live data from the local database.
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const [today, sender, demo] = await Promise.all([loadToday(), getDb().then(getSenderSettings), getDb().then(demoShell)]);
  const city = sender.timeZone.split("/").pop()!.replace(/_/g, " ");
  const name = sender.name || "Me";
  const due = today.stats[0];
  const team = today.stats[1].value;
  return (
    <AppShell
      user={{ initials: initials(name), name: sender.firstName ?? name, meta: `${city} · ${sender.language === "fi" ? "FI / EN" : "EN / FI"}` }}
      demo={demo}
      badges={{ "/": { count: due.value, urgent: due.urgent }, "/team": { count: team } }}
    >
      {children}
    </AppShell>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { Page } from "@/components/shell/page";
import { Empty, Section } from "@/components/ui/section";
import { loadToday } from "../_data/today";

export const metadata: Metadata = { title: "Team" };

/** Requests from account owners, one section per person. */
export default async function TeamPage() {
  const { team } = await loadToday();
  const total = team.reduce((n, t) => n + t.requests.length, 0);
  return (
    <Page eyebrow={`${total} open requests`} title="Team">
      {team.length === 0 ? (
        <Empty>No open requests from the team.</Empty>
      ) : (
        <div className="grid grid-cols-1 gap-10 md:grid-cols-2 xl:grid-cols-3">
          {team.map((t) => (
            <Section
              key={t.id}
              id={`tm-${t.id}`}
              title={t.name}
              aside={<span className="tabular">{t.requests.length}</span>}
            >
              <ul className="stagger">
                {t.requests.map((r, i) => (
                  <li key={r.id} style={{ "--i": i } as React.CSSProperties}>
                    <Link
                      href={r.accountId ? `/accounts/${r.accountId}` : "/team"}
                      className="flex flex-col border-b border-rule px-1 py-3 transition-colors duration-(--duration-quick) hover:bg-hover"
                    >
                      <span className="font-semibold">{r.text}</span>
                      <span className="text-small text-ink-3">{r.meta}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Section>
          ))}
        </div>
      )}
    </Page>
  );
}

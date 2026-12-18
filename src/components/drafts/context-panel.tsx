import Link from "next/link";
import type { ComposeContext } from "./types";

const short = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short" });
const long = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const CH: Record<string, string> = { email: "Email", linkedin: "LinkedIn", call: "Call", meeting: "Meeting", note: "Note" };
const SRC: Record<string, string> = { web: "Web", registry: "Registry", email: "Email", linkedin_manual: "LinkedIn", voice: "Voice note", import: "Import", user: "You" };

function until(iso: string) {
  const days = Math.round((new Date(iso).getTime() - Date.now()) / 86_400_000);
  if (days < 45) return `in ${Math.max(days, 0)}d`;
  return `in ${Math.round(days / 30)}mo`;
}

function host(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Left edge of the Letter: who, why now (business drivers), what happened, what we know (with sources). */
export function ContextPanel({ ctx }: { ctx: ComposeContext }) {
  const m = ctx.drivers[0];
  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-1">
                <h2 className="font-display text-[1.625rem] leading-[1.05] font-semibold tracking-[-0.03em]">{ctx.contact.fullName}</h2>
        <span className="text-ink-2">{ctx.contact.title ?? "–"}</span>
        <Link href={`/accounts/${ctx.account.id}`} className="self-start font-medium underline decoration-rule underline-offset-4 hover:decoration-ink">
          {ctx.account.name}
        </Link>
        <span className="text-small text-ink-3">
          {[ctx.account.industry, ctx.contact.language?.toUpperCase(), ctx.contact.email].filter(Boolean).join(" · ")}
        </span>
      </section>

      {m && (
        <section className="flex flex-col gap-1.5 border-t border-ink pt-3">
          <span className="micro">{m.label}</span>
          <span className="font-display text-[1.375rem] leading-tight font-semibold tracking-[-0.02em] tabular">
            {m.name}
            {m.date && <span className="block text-[1.0625rem]">{long.format(new Date(m.date))}</span>}
          </span>
          <span className="text-small text-ink-2">
            {[m.phase, m.entityName, m.date ? (m.kind === "trigger" && m.daysTo !== null && m.daysTo < 0 ? `${-m.daysTo}d ago` : until(m.date)) : null].filter(Boolean).join(" · ")}
            {!m.confirmed && <span className="text-ink-3"> · unconfirmed</span>}
          </span>
          {ctx.drivers.length > 1 && <span className="text-small text-ink-3">+{ctx.drivers.length - 1}</span>}
        </section>
      )}

      {/* library stream: playbook for the latest objection */}
      {ctx.objection && (
        <section className="flex flex-col gap-2 border-t border-ink pt-3">
          <span className="micro">Objection · {ctx.objection.type.replace(/_/g, " ")}</span>
          {ctx.objection.answers.length === 0 ? (
            <span className="text-small text-ink-3">No answer</span>
          ) : (
            ctx.objection.answers.map((a, i) => (
              <div key={i} className="flex flex-col gap-0.5 border-b border-rule pb-2 text-small">
                <span className="text-ink-3">{a.productName}: {a.objection}</span>
                <span className="text-ink">{a.answer}</span>
              </div>
            ))
          )}
        </section>
      )}

      <section className="flex flex-col border-t border-ink pt-3">
        <span className="micro pb-1">Touches</span>
        {ctx.interactions.length === 0 ? (
          <span className="py-2 text-small text-ink-3">None</span>
        ) : (
          <ol>
            {ctx.interactions.map((i) => (
              <li key={i.id} className="grid grid-cols-[3.25rem_minmax(0,1fr)] gap-2 border-b border-rule py-2 text-small">
                <span className="text-ink-3 tabular">{short.format(new Date(i.at))}</span>
                <span className="min-w-0">
                  <span className="font-semibold">
                    {CH[i.channel] ?? i.channel}
                    {i.direction === "inbound" ? " in" : ""}
                  </span>{" "}
                  <span className="text-ink-2">{i.summary ?? i.subject}</span>
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="flex flex-col border-t border-ink pt-3">
        <span className="micro pb-1">Facts</span>
        {ctx.facts.length === 0 ? (
          <span className="py-2 text-small text-ink-3">None</span>
        ) : (
          <ul>
            {ctx.facts.map((f) => (
              <li key={f.id} className="flex flex-col gap-0.5 border-b border-rule py-2 text-small">
                <span className="text-ink">{f.claim}</span>
                <span className="text-[11px] text-ink-3">
                  {SRC[f.source] ?? f.source}
                  {f.sourceUrl && (
                    <>
                      {" · "}
                      <a href={f.sourceUrl} target="_blank" rel="noreferrer" className="underline decoration-rule underline-offset-2 hover:text-ink">
                        {host(f.sourceUrl)} ↗
                      </a>
                    </>
                  )}
                  {f.foundAt && ` · ${short.format(new Date(f.foundAt))}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {ctx.keyDates.length > 0 && (
        <section className="flex flex-col border-t border-ink pt-3">
          <span className="micro pb-1">Dates</span>
          {ctx.keyDates.map((k) => (
            <span key={k.id} className="grid grid-cols-[3.25rem_minmax(0,1fr)] gap-2 border-b border-rule py-2 text-small">
              <span className="text-ink-3 tabular">{short.format(new Date(k.date))}</span>
              <span>{k.reason}</span>
            </span>
          ))}
        </section>
      )}
    </div>
  );
}

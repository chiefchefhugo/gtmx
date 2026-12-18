import type { ReactNode } from "react";

const runningDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/London",
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

/**
 * Running index line under the top bar, like a Swiss poster:
 * "01 — Today · Friday 18 December 2026 · Outlook status".
 */
export function IndexLine({ index, section, meta }: { index?: number; section: string; meta?: ReactNode }) {
  return (
    <div className="micro flex flex-wrap justify-between gap-x-6 gap-y-1 border-b border-ink pb-2.5 max-lg:pr-12">
      <span>
        {index !== undefined && `${String(index).padStart(2, "0")} — `}
        {section}
      </span>
      <span className="max-sm:hidden">{meta ?? runningDate.format(new Date())}</span>
      <span className="flex items-center gap-1.5 max-md:hidden">
        <span aria-hidden className="size-1.5 rounded-full bg-ink-3" />
        Outlook not connected
      </span>
    </div>
  );
}

/** Standard screen frame: index line, optional big title and actions. */
export function Page({
  index,
  section,
  meta,
  title,
  actions,
  children,
}: {
  index?: number;
  section: string;
  meta?: ReactNode;
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto flex w-full max-w-[85rem] flex-col gap-8 px-5 pt-6 pb-16 sm:px-8 lg:gap-10 lg:px-10 lg:pt-10">
      <IndexLine index={index} section={section} meta={meta} />
      {(title || actions) && (
        <header className="flex flex-wrap items-end justify-between gap-6">
          {title && <h1 className="font-display text-[3.5rem] leading-[0.95] font-semibold tracking-[-0.04em] lg:text-[4.5rem]">{title}</h1>}
          {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
        </header>
      )}
      {children}
    </main>
  );
}

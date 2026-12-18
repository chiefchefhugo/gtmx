import type { ReactNode } from "react";

/** Standard screen frame: eyebrow, big title, optional actions, 1px ink rule. */
export function Page({
  eyebrow,
  title,
  actions,
  children,
}: {
  eyebrow?: string;
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto flex max-w-[90rem] flex-col gap-8 px-5 pt-6 pb-14 sm:px-8 lg:gap-10 lg:px-12 lg:pt-10">
      <header className="flex flex-wrap items-end justify-between gap-6 border-ink lg:border-b lg:pb-6">
        <div className="flex flex-col gap-1.5">
          {eyebrow && <span className="eyebrow text-ink-3">{eyebrow}</span>}
          <h1 className="font-display text-display font-semibold">{title}</h1>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
      </header>
      {children}
    </main>
  );
}

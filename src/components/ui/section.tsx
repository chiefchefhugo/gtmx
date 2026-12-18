import type { ReactNode } from "react";

/**
 * Section: uppercase tracked heading over a strong 1px ink rule. No cards, no boxes.
 * `aside` sits on the right: a caption, a count or a link.
 */
export function Section({
  id,
  title,
  aside,
  children,
  className = "",
}: {
  id: string;
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section aria-labelledby={id} className={`flex flex-col ${className}`}>
      <div className="flex items-baseline justify-between gap-4 border-b border-ink pb-3">
        <h2 id={id} className="eyebrow">
          {title}
        </h2>
        {aside && <div className="text-small text-ink-3">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-4 text-small text-ink-3">{children}</p>;
}

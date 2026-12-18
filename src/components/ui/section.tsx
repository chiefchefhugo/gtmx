import type { ReactNode } from "react";

/**
 * Section: heading over a strong 1px ink rule. No cards, no boxes.
 * size "title" = 22px display heading (main content), "micro" = 11px tracked label (side content).
 */
export function Section({
  id,
  title,
  aside,
  size = "title",
  rule = true,
  children,
  className = "",
}: {
  id: string;
  title: string;
  aside?: ReactNode;
  size?: "title" | "micro";
  rule?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section aria-labelledby={id} className={`flex flex-col ${className}`}>
      <div className={`flex items-baseline justify-between gap-4 pb-3 ${rule ? "border-b border-ink" : ""}`}>
        <h2
          id={id}
          className={size === "title" ? "font-display text-[1.375rem] leading-tight font-semibold tracking-[-0.02em]" : "micro"}
        >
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

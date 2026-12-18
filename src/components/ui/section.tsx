import Link from "next/link";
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

/**
 * Empty state: one helpful sentence and, when there is a next step, one action (onboarding stream).
 * `action` is a link or a button; pass `<EmptyLink href>` for navigation.
 */
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  if (!action) return <p className="py-4 text-small text-ink-3">{children}</p>;
  return (
    <div className="flex flex-col items-start gap-1 py-4">
      <p className="text-small text-ink-3">{children}</p>
      {action}
    </div>
  );
}

const emptyAction = "-mx-1 flex min-h-11 items-center px-1 text-small font-semibold text-ink underline underline-offset-4";
export function EmptyLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={emptyAction}>
      {children}
    </Link>
  );
}
export function EmptyButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={emptyAction}>
      {children}
    </button>
  );
}

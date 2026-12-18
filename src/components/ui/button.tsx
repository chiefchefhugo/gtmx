import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

type Variant = "primary" | "signal" | "secondary" | "quiet";

const base =
  "inline-flex h-11 items-center justify-center gap-2 px-4 text-body font-semibold select-none " +
  "transition-[transform,background-color,color] duration-(--duration-quick) ease-(--ease-out) active:scale-[0.98] " +
  "disabled:pointer-events-none disabled:opacity-40";

const variants: Record<Variant, string> = {
  // One per screen.
  primary: "bg-ink text-paper hover:bg-ink-2",
  // Red means act now: overdue, urgent. Never decorative.
  signal: "bg-signal text-paper hover:bg-signal-press",
  secondary: "border border-ink text-ink hover:bg-ink hover:text-paper",
  quiet: "text-ink-2 hover:text-ink hover:bg-wash",
};

export function Button({
  variant = "secondary",
  className = "",
  ...props
}: ComponentProps<"button"> & { variant?: Variant }) {
  return <button className={`${base} ${variants[variant]} ${className}`} {...props} />;
}

export function ButtonLink({
  variant = "secondary",
  className = "",
  href,
  children,
}: {
  variant?: Variant;
  className?: string;
  href: string;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={`${base} ${variants[variant]} ${className}`}>
      {children}
    </Link>
  );
}

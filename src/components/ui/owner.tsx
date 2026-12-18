import { initials as toInitials } from "@/components/dashboard/view";

/**
 * Owner badge: the account owner's initials in an outlined square.
 * Sits at the end of a row or card so "who owns this" reads apart from the data.
 * Filled ink when it is you. Dashed and empty when nobody owns it.
 * The full name rides in title + aria-label, so the badge stays two letters.
 */
export function OwnerBadge({
  name,
  me = false,
  size = "sm",
  className = "",
}: {
  name?: string | null;
  me?: boolean;
  size?: "xs" | "sm" | "md";
  className?: string;
}) {
  const dim = size === "xs" ? "size-5 text-[9px]" : size === "md" ? "size-8 text-[12px]" : "size-6 text-[10px]";
  if (!name) {
    return (
      <span
        title="Unassigned"
        aria-label="Unassigned"
        className={`inline-flex shrink-0 items-center justify-center border border-dashed border-line text-ink-3 ${dim} ${className}`}
      >
        –
      </span>
    );
  }
  return (
    <span
      title={name}
      aria-label={`Owner ${name}`}
      className={`inline-flex shrink-0 items-center justify-center font-semibold tracking-[0.02em] tabular ${dim} ${
        me ? "bg-ink text-paper" : "border border-ink text-ink"
      } ${className}`}
    >
      {toInitials(name)}
    </span>
  );
}

/**
 * Tags: turn a "a · b · c" reason line into short separate chips.
 * Use this instead of printing a run-on sentence of reasons.
 */
export function Tags({ text, items, onInk = false, max = 3 }: { text?: string; items?: string[]; onInk?: boolean; max?: number }) {
  const list = (items ?? splitReasons(text ?? "")).slice(0, max);
  if (list.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1.5">
      {list.map((t, i) => (
        <span
          key={i}
          className={`inline-flex h-6 items-center px-2 text-[12px] leading-none whitespace-nowrap ${
            onInk
              ? i === 0
                ? "bg-paper font-semibold text-ink"
                : "border border-[#3d3d3d] text-[#d0d0d0]"
              : i === 0
                ? "bg-wash font-semibold text-ink"
                : "border border-rule text-ink-2"
          }`}
        >
          {t}
        </span>
      ))}
    </span>
  );
}

/** "Norway e-invoicing in 14 days · no touch since Dec 2025 · Opened a new distribution centre" → ["Norway e-invoicing 14d", "Last touch Dec 2025", "New distribution centre"] */
export function splitReasons(s: string): string[] {
  return s
    .split(/\s+·\s+/)
    .map((p) => shortReason(p.trim()))
    .filter(Boolean);
}

export function shortReason(p: string): string {
  return p
    .replace(/\bin (\d+) days?\b/i, "$1d")
    .replace(/\bin (\d+) months?\b/i, "$1mo")
    .replace(/^no touch since /i, "Last touch ")
    .replace(/^no reply in (\d+) working days$/i, "No reply $1d")
    .replace(/^(Opened|Announced|Launched) an? (new )?/i, (_m, _v, n) => (n ? "New " : ""))
    .replace(/^New CFO appointed$/i, "New CFO")
    .replace(/^team request$/i, "Team ask")
    .replace(/^./, (c) => c.toUpperCase());
}

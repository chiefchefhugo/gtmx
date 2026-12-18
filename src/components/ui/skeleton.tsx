import type { CSSProperties, ReactNode } from "react";
import { IndexLine } from "../shell/page";

/**
 * Skeletons (quality stream): grey blocks at the exact size of what replaces them, so nothing
 * jumps when content streams in. No spinners. A slow opacity breathe; none with reduced motion.
 * Hidden from assistive tech; the wrapper announces "Loading" once.
 */
export function Bone({ className = "", style }: { className?: string; style?: CSSProperties }) {
  return <span aria-hidden className={`skeleton block bg-wash ${className}`} style={style} />;
}

/** A text line: height of the line box, bone at cap height. */
export function LineBone({ w = "100%", className = "" }: { w?: string; className?: string }) {
  return (
    <span aria-hidden className={`flex h-[1.27rem] items-center ${className}`}>
      <Bone className="h-[0.7em] w-full" style={{ maxWidth: w }} />
    </span>
  );
}

/** Rows like the ledgers: hairline under each, fixed height. */
export function RowBones({ rows = 6, height = "h-[4.6rem]", widths = ["62%", "48%", "71%", "55%", "66%", "44%"] }: { rows?: number; height?: string; widths?: string[] }) {
  return (
    <ul aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className={`flex flex-col justify-center gap-2 border-b border-rule px-3 ${height}`}>
          <Bone className="h-3 w-full" style={{ maxWidth: widths[i % widths.length] }} />
          <Bone className="h-2.5 w-full" style={{ maxWidth: `calc(${widths[(i + 2) % widths.length]} - 12%)` }} />
        </li>
      ))}
    </ul>
  );
}

/** Section heading over an ink rule, as in ui/section.tsx. */
export function SectionBone({ w = "9rem", children, className = "" }: { w?: string; children?: ReactNode; className?: string }) {
  return (
    <div className={`flex min-w-0 flex-col ${className}`}>
      <div className="flex h-[2.6rem] items-center border-b border-ink pb-3">
        <Bone className="h-5" style={{ width: w }} />
      </div>
      {children}
    </div>
  );
}

/** Same frame as shell/page.tsx Page, so the index line and gutters never move. */
export function PageSkeleton({ index, section, children }: { index?: number; section: string; children: ReactNode }) {
  return (
    <main
      aria-busy="true"
      className="mx-auto flex w-full max-w-[85rem] flex-col gap-8 px-5 pt-6 pb-16 sm:px-8 lg:gap-10 lg:px-10 lg:pt-10"
    >
      <IndexLine index={index} section={section} />
      <span role="status" className="sr-only">
        Loading {section}
      </span>
      {children}
    </main>
  );
}

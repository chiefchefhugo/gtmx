"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { depth, navIndex } from "./nav";

// Survives template remounts: the path we came from.
let previousPath: string | null = null;
// quality stream: the path whose skeleton already slid in (app-shell.tsx); its screen then only fades.
let skeletonPath: string | null = null;
export const skeletonShownFor = (path: string | null) => {
  skeletonPath = path;
};

export function directionFor(from: string | null, to: string): "forward" | "back" | "up" | "none" | "fade" {
  if (skeletonPath === to) return "fade";
  if (from === null || from === to) return "none"; // first paint: no animation, fastest LCP
  const a = navIndex(from);
  const b = navIndex(to);
  if (a === b) return depth(to) > depth(from) ? "up" : "back"; // into a detail page, or out of it
  return b > a ? "forward" : "back";
}

/**
 * Slides each new screen in from the direction of travel.
 * Used from app/(app)/template.tsx, which remounts on every navigation.
 * Transform + opacity only, 220ms ease-out; reduced motion gets a 120ms fade (motion.css).
 */
export function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const dir = useRef(directionFor(previousPath, pathname)).current;

  useLayoutEffect(() => {
    previousPath = pathname;
    skeletonPath = null;
  }, [pathname]);

  return (
    <div className="page-enter" data-dir={dir}>
      {children}
    </div>
  );
}

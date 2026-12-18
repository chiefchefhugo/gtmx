import type { ReactNode } from "react";
import { PageTransition } from "@/components/shell/page-transition";

// A template remounts on every navigation, so each screen gets its entrance.
export default function Template({ children }: { children: ReactNode }) {
  return <PageTransition>{children}</PageTransition>;
}

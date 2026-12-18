/**
 * Main navigation. Order matters: it sets the slide direction between screens
 * (moving right in the list slides in from the right, moving left slides from the left).
 */
export type NavItem = {
  href: string;
  label: string;
  hint: string; // two to four words, shown on hover / long press
  icon: IconName;
  mobile: boolean; // shown in the phone tab bar (four max)
};

export type IconName = "today" | "accounts" | "drafts" | "team" | "pipeline" | "briefs" | "search" | "mic";

export const NAV: NavItem[] = [
  { href: "/", label: "Today", hint: "What to do next", icon: "today", mobile: true },
  { href: "/accounts", label: "Accounts", hint: "Companies and people", icon: "accounts", mobile: true },
  { href: "/drafts", label: "Drafts", hint: "Messages in progress", icon: "drafts", mobile: true },
  { href: "/team", label: "Team", hint: "Requests by teammate", icon: "team", mobile: false },
  { href: "/pipeline", label: "Pipeline", hint: "Meetings to deals", icon: "pipeline", mobile: true },
  { href: "/briefs", label: "Briefs", hint: "Updates for owners", icon: "briefs", mobile: false },
];

/** Index of the nav section a path belongs to, or -1. */
export function navIndex(pathname: string): number {
  if (pathname === "/") return 0;
  // polish stream: campaigns are batch drafting, so they live under 03 Drafts.
  if (pathname === "/campaigns" || pathname.startsWith("/campaigns/")) return NAV.findIndex((n) => n.href === "/drafts");
  return NAV.findIndex((n) => n.href !== "/" && (pathname === n.href || pathname.startsWith(n.href + "/")));
}

/** Path depth, used to slide "up" into detail screens and "back" out of them. */
export function depth(pathname: string): number {
  return pathname.split("/").filter(Boolean).length;
}

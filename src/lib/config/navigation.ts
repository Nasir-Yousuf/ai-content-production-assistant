export type NavIconName =
  | "layout-dashboard"
  | "mic"
  | "sparkles"
  | "file-text"
  | "search"
  | "message-square-text"
  | "activity"
  | "settings";

export interface NavigationItem {
  label: string;
  href: string;
  description: string;
  icon: NavIconName;
}

export const PRIMARY_NAV_ITEMS: readonly NavigationItem[] = [
  {
    label: "Overview",
    href: "/",
    description: "Workspace status, pipeline, and quick links",
    icon: "layout-dashboard",
  },
  {
    label: "My Podcasts",
    href: "/podcasts",
    description: "Manage shows, episodes, and production status",
    icon: "mic",
  },
  {
    label: "Generate Content",
    href: "/generate",
    description: "Content formats and generation workspace",
    icon: "sparkles",
  },
  {
    label: "Transcript Library",
    href: "/transcripts",
    description: "Stored transcripts and vector search index",
    icon: "file-text",
  },
  {
    label: "Semantic Search",
    href: "/search",
    description: "Search across transcripts with vector embeddings",
    icon: "search",
  },
  {
    label: "Ask AI",
    href: "/ask",
    description: "Grounded Q&A assistant across saved episodes",
    icon: "message-square-text",
  },
  {
    label: "Monitoring",
    href: "/monitoring",
    description: "Latency, errors, tokens, and evaluation results",
    icon: "activity",
  },
  {
    label: "Settings",
    href: "/settings",
    description: "Environment readiness and platform configuration",
    icon: "settings",
  },
] as const;

export function getActiveNavItem(pathname: string): NavigationItem | undefined {
  if (pathname === "/") {
    return PRIMARY_NAV_ITEMS[0];
  }

  return PRIMARY_NAV_ITEMS.find(
    (item) => item.href !== "/" && pathname.startsWith(item.href)
  );
}

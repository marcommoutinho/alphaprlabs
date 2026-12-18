import type { AppRole } from "@/lib/app/identity";

export type NavItem = {
  key: string;
  label: string;
  href: string;
  /** Path prefixes that make this item current (its route and sub-screens). */
  match: readonly string[];
};

/** True when `pathname` is `prefix` itself or a path below it. */
export function isUnder(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

// ── Research ────────────────────────────────────────────
const TODAY: NavItem = { key: "today", label: "Today", href: "/app/today", match: ["/app/today"] };
const CYCLES: NavItem = {
  key: "cycles",
  label: "Cycles",
  href: "/app/cycles",
  // The mix is set in the cycle builder (R4b) and shown on the log sheet; the
  // calculator page stays for a cycle's saved mix (R3's mix row links to it)
  // and belongs to Cycles.
  match: ["/app/cycles", "/app/calculator"],
};
const PROGRESS: NavItem = {
  key: "progress",
  label: "Progress",
  href: "/app/progress",
  match: ["/app/progress"],
};
const LIBRARY: NavItem = { key: "library", label: "Library", href: "/app/library", match: ["/app/library"] };
/** The researcher's own pages: highlight Me on the phone. */
const ME: NavItem = {
  key: "me",
  label: "Me",
  href: "/app/me",
  match: ["/app/me", "/app/notifications", "/app/install", "/app/supplements"],
};

const SUPPLIES: NavItem = { key: "supplies", label: "Vials and supplies", href: "/app/supplies", match: ["/app/supplies"] };
const ALERTS: NavItem = { key: "supply-alerts", label: "Supply alerts", href: "/app/supplies/alerts", match: ["/app/supplies/alerts"] };

// ── Business (admins) ───────────────────────────────────
const OVERVIEW: NavItem = {
  key: "overview",
  label: "Overview",
  // A1 / A2 Business overview, A13 / D9 12 months (V5).
  href: "/admin/business",
  match: ["/admin/business"],
};
const STOCK: NavItem = { key: "stock", label: "Stock", href: "/admin/inventory", match: ["/admin/inventory"] };
const LEDGER: NavItem = {
  key: "ledger",
  label: "Ledger",
  // A7 / A14 / D5: sales and purchases by day or month. The old
  // /admin/sales redirects here; its outside buyers page stays under it.
  href: "/admin/ledger",
  match: ["/admin/ledger", "/admin/sales"],
};
const ADMIN_LIBRARY: NavItem = {
  key: "admin-library",
  label: "Library",
  // A8 / D6 Library: Peptides | Templates (V7). The old /admin/templates
  // redirects to /admin/library/templates.
  href: "/admin/library",
  match: ["/admin/library", "/admin/templates"],
};
const PEOPLE: NavItem = {
  key: "people",
  label: "People",
  // A11 / D8 People and A12 a researcher's shared history (V7). The old
  // /admin/invitations and /admin/support addresses redirect here.
  href: "/admin/people",
  match: ["/admin/people", "/admin/invitations", "/admin/support"],
};
/** The admin's Business link in More opens Overview. */
const BUSINESS: NavItem = { key: "business", label: "Business", href: OVERVIEW.href, match: ["/admin"] };

const BUSINESS_ITEMS: readonly NavItem[] = [OVERVIEW, STOCK, LEDGER, ADMIN_LIBRARY, PEOPLE];

/** Signal keeps Today and Cycles on the dock. The remaining entries live in More. */
export function tabsFor(role: AppRole): readonly NavItem[] {
  return [TODAY, CYCLES, PROGRESS, LIBRARY, SUPPLIES, ALERTS, ME, ...(role === "admin" ? [BUSINESS] : [])];
}

/** The five destinations in the Business dock. */
export function businessItems(): readonly NavItem[] {
  return BUSINESS_ITEMS;
}

/**
 * The key of the item that owns `pathname`, or null. Should two items ever
 * own the same page (Overview and Ledger shared Sales & gross profit until
 * V5), `chosen`, the item the person last picked, wins when it is one of
 * them, so exactly one item is current and it is the one they clicked;
 * otherwise the first owner.
 */
export function activeKey(
  items: readonly { key: string; match: readonly string[] }[],
  pathname: string,
  chosen: string | null = null,
): string | null {
  const owners = items.filter((item) => item.match.some((prefix) => isUnder(pathname, prefix)));
  // A nested destination such as Supply alerts owns its more specific URL.
  const exact = owners.find(item => item.match.includes(pathname));
  return (owners.find((item) => item.key === chosen) ?? exact ?? owners[0])?.key ?? null;
}

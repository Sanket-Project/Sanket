import {
  Activity, BarChart3, Boxes, CircleDollarSign, CreditCard, Database, LayoutDashboard, LineChart,
  Settings, ShieldCheck, ShoppingBag, Target, User, Warehouse, Webhook, type AppIcon,
} from "@/components/ui/icons";
import type { IndustryCode, UserRole } from "@/types/api";

export interface NavLeaf { id: string; label: string; to: string; exact?: boolean; keywords?: string[]; longLabel?: string }
export interface NavEntry extends NavLeaf { icon: AppIcon; badge?: "decisions" | "risk"; children?: NavLeaf[]; tabs?: NavLeaf[]; industries?: IndustryCode[]; roles?: UserRole[] }
/** A section's colour; the matching `.tone-*` class is in index.css. */
export type NavTone = "bronze" | "teal" | "plum" | "olive" | "slate";
export interface NavGroup { id: string; label: string | null; placement: "main" | "footer"; tone: NavTone; entries: NavEntry[] }
export interface HiddenRoute extends NavLeaf { group: string; parent?: string; icon: AppIcon; roles?: UserRole[] }
export interface Crumb { label: string; href?: string }
export interface Destination { id: string; label: string; to: string; groupLabel: string; icon: AppIcon; keywords: string[] }

export const RELEASE_ADMIN_ROLES: UserRole[] = ["owner", "admin"];

/** The one source for the sidebar, breadcrumbs and quick actions (spec §5.1). Forecasting leads: it is what customers buy. */
export const NAV_GROUPS: NavGroup[] = [
  { id: "forecasting", label: "Forecasting", placement: "main", tone: "bronze", entries: [
    { id: "dashboard", label: "Dashboard", to: "/workspace", exact: true, icon: LayoutDashboard, keywords: ["home", "brief"] },
    { id: "forecasts", label: "Forecasts", to: "/workspace/forecasts", icon: LineChart, keywords: ["demand", "chronos", "prediction", "standard forecast"],
      tabs: [{ id: "hybrid", label: "Hybrid", longLabel: "Hybrid forecast", to: "/workspace/forecasts/hybrid", keywords: ["scenario", "trends"] }] },
    { id: "buying-sheet", label: "Buying sheet", to: "/workspace/buying-sheet", icon: ShoppingBag, keywords: ["buy plan", "replenishment", "production"] },
    { id: "decisions", label: "Decisions", to: "/workspace/decisions", icon: Target, badge: "decisions", keywords: ["orders", "recommendations"] },
  ] },
  { id: "stock", label: "Stock", placement: "main", tone: "teal", entries: [
    { id: "catalog", label: "Catalog", to: "/workspace/products", icon: Boxes, children: [
      { id: "products", label: "Products", to: "/workspace/products" },
      { id: "skus", label: "SKUs", to: "/workspace/skus" },
    ] },
    { id: "inventory", label: "Inventory", to: "/workspace/inventory", icon: Warehouse, badge: "risk", children: [
      { id: "stock-levels", label: "Stock levels", to: "/workspace/inventory", keywords: ["warehouse", "inventory"] },
      { id: "alerts", label: "Shortage alerts", to: "/workspace/alerts", keywords: ["stockout", "risk"] },
    ] },
  ] },
  { id: "insights", label: "Insights", placement: "main", tone: "plum", entries: [
    { id: "analytics", label: "Analytics", to: "/workspace/sales-analytics", icon: BarChart3, children: [
      { id: "sales", label: "Sales", to: "/workspace/sales-analytics", keywords: ["revenue", "sales analytics"] },
      { id: "trends", label: "Market trends", to: "/workspace/trends", keywords: ["signals", "trend analysis"] },
      { id: "roi", label: "ROI", to: "/workspace/roi", keywords: ["savings", "return"] },
    ] },
  ] },
  { id: "compliance", label: "Compliance", placement: "main", tone: "olive", entries: [
    { id: "gxp", label: "GxP batches", to: "/workspace/pharma/batches", icon: ShieldCheck, industries: ["pharma"], keywords: ["batches", "lots"] },
  ] },
  { id: "workspace", label: null, placement: "footer", tone: "slate", entries: [
    { id: "data", label: "Data & connections", to: "/workspace/data-quality", icon: Database, children: [
      { id: "data-quality", label: "Data quality", to: "/workspace/data-quality" },
      { id: "integrations", label: "Integrations", to: "/workspace/integrations", keywords: ["upload", "import", "connect"] },
      { id: "whatsapp", label: "WhatsApp digest", to: "/workspace/notifications", keywords: ["notifications"] },
    ] },
    { id: "settings", label: "Settings", to: "/workspace/settings", icon: Settings },
  ] },
];

/** Pages that exist without a sidebar entry. They still get breadcrumbs and quick actions. */
export const HIDDEN_ROUTES: HiddenRoute[] = [
  { id: "live-sales", label: "Live sales", to: "/workspace/live-sales", group: "Insights", parent: "Analytics", icon: Activity },
  { id: "financial", label: "Financial impact", to: "/workspace/financial", group: "Insights", parent: "Analytics", icon: CircleDollarSign },
  { id: "webhooks", label: "Webhooks", to: "/workspace/webhooks", group: "Data & connections", icon: Webhook },
  { id: "billing", label: "Billing", to: "/workspace/billing", group: "Account", icon: CreditCard },
  { id: "profile", label: "Profile", to: "/workspace/profile", group: "Account", icon: User },
  // Release admin lives in Settings > Administration; /workspace/admin redirects there.
  { id: "model-releases", label: "Model releases", to: "/workspace/settings?tab=admin", group: "Settings", icon: ShieldCheck, roles: RELEASE_ADMIN_ROLES,
    keywords: ["release admin", "models", "jobs", "release", "audits", "administration"] },
];

const clean = (pathname: string) => pathname.replace(/\/+$/, "") || "/";

export function leafActive(leaf: Pick<NavLeaf, "to" | "exact">, pathname: string): boolean {
  const path = clean(pathname);
  return leaf.exact ? path === leaf.to : path === leaf.to || path.startsWith(`${leaf.to}/`);
}

export function navForIndustry(industry: IndustryCode, role: UserRole | null = null): NavGroup[] {
  return NAV_GROUPS
    .map((group) => ({ ...group, entries: group.entries.filter((entry) =>
      (!entry.industries || entry.industries.includes(industry)) && (!entry.roles || (role !== null && entry.roles.includes(role))),
    ) }))
    .filter((group) => group.entries.length > 0);
}

function trail(path: string): Crumb[] | null {
  for (const group of NAV_GROUPS) {
    const head: Crumb[] = group.label ? [{ label: group.label }] : [];
    for (const entry of group.entries) {
      if (entry.children) {
        for (const child of entry.children) {
          if (!leafActive(child, path)) continue;
          return [...head, { label: entry.label, href: entry.children[0].to }, { label: child.label, href: child.to },
            ...(path === child.to ? [] : [{ label: "Detail" }])];
        }
        continue;
      }
      for (const tab of entry.tabs ?? []) {
        if (leafActive(tab, path)) return [...head, { label: entry.label, href: entry.to }, { label: tab.label, href: tab.to }];
      }
      if (leafActive(entry, path)) return [...head, { label: entry.label, href: entry.to }, ...(path === entry.to ? [] : [{ label: "Detail" }])];
    }
  }
  for (const hidden of HIDDEN_ROUTES) {
    if (leafActive(hidden, path)) return [{ label: hidden.group }, ...(hidden.parent ? [{ label: hidden.parent }] : []), { label: hidden.label, href: hidden.to }];
  }
  return null;
}

/** The current page is the last crumb and carries no link. */
export function breadcrumbsFor(pathname: string): Crumb[] {
  const crumbs = trail(clean(pathname)) ?? [{ label: "Dashboard", href: "/workspace" }];
  const last = crumbs[crumbs.length - 1];
  return [...crumbs.slice(0, -1), { label: last.label }];
}

export function allDestinations(industry: IndustryCode, role: UserRole | null = null): Destination[] {
  const out: Destination[] = [];
  for (const group of navForIndustry(industry, role)) {
    for (const entry of group.entries) {
      const groupLabel = group.label ?? entry.label;
      if (entry.children) {
        for (const child of entry.children) out.push({ id: child.id, label: child.longLabel ?? child.label, to: child.to, groupLabel: entry.label, icon: entry.icon, keywords: child.keywords ?? [] });
      } else {
        out.push({ id: entry.id, label: entry.longLabel ?? entry.label, to: entry.to, groupLabel, icon: entry.icon, keywords: entry.keywords ?? [] });
      }
      for (const tab of entry.tabs ?? []) out.push({ id: tab.id, label: tab.longLabel ?? tab.label, to: tab.to, groupLabel: entry.label, icon: entry.icon, keywords: tab.keywords ?? [] });
    }
  }
  const allowed = HIDDEN_ROUTES.filter((hidden) => !hidden.roles || (role !== null && hidden.roles.includes(role)));
  for (const hidden of allowed) out.push({ id: hidden.id, label: hidden.label, to: hidden.to, groupLabel: hidden.parent ?? hidden.group, icon: hidden.icon, keywords: hidden.keywords ?? [] });
  return out;
}

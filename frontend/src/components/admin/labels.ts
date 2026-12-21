import type { ActivityBucket, BadgeLevel, ComponentStatus, CustomerSort, ModelStatus, PlatformRole, TenantKind } from "@/api/admin";
import type { IndustryCode, TenantStatus } from "@/types/api";
import { INDUSTRY_THEME } from "@/utils/colors";

export const ROLE_LABEL: Record<PlatformRole, string> = {
  support: "Support",
  admin: "Admin",
  super_admin: "Super admin",
};

export const ENVIRONMENT_LABEL: Record<string, string> = {
  development: "Development",
  staging: "Staging",
  production: "Production",
};

export const PERMISSION_TEXT: Record<string, string> = {
  "platform:read": "See every customer's directory, counts and health",
  "support:open": "Open a short support session to look at one customer's data",
  "tenants:write": "Create, edit, suspend and reactivate customer workspaces",
  "users:write": "Invite people and change customer roles",
  "billing:write": "Assign or cancel a customer's plan",
  "data:write": "Import history on a customer's behalf",
  "jobs:write": "Run forecasts and retry failed jobs",
  "tenants:archive": "Archive and unarchive workspaces",
  "billing:contract": "Activate enterprise contracts",
};

export const COMPONENT_STATUS_LABEL: Record<ComponentStatus, string> = {
  ok: "Working",
  degraded: "Needs a look",
  down: "Down",
  not_configured: "Not set up",
};

export const TENANT_STATUS_LABEL: Record<TenantStatus, string> = {
  trial: "Trial",
  active: "Active",
  suspended: "Suspended",
  cancelled: "Cancelled",
};

export const MODEL_STATUS_LABEL: Record<ModelStatus, string> = {
  promoted: "Promoted",
  native: "Native Chronos\u20112",
  none: "No forecast yet",
};

export const BADGE_LEVEL_LABEL: Record<BadgeLevel, string> = { red: "Red", yellow: "Yellow", green: "Green" };

export const ACTIVITY_LABEL: Record<ActivityBucket, string> = {
  "7d": "Signed in this week",
  "30d": "Signed in this month",
  dormant: "Gone quiet (30+ days)",
  never: "Never signed in",
};

export const KIND_LABEL: Record<TenantKind, string> = { customer: "Customers", internal: "Internal", sandbox: "Sandbox" };

export const SORT_LABEL: Record<CustomerSort, string> = {
  health: "Health, red first",
  name: "Name",
  last_login: "Last login",
  last_data: "Last data",
  last_forecast: "Last forecast",
  created: "Newest",
};

export const CUSTOMER_ROLE_LABEL: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  analyst: "Analyst",
  viewer: "Viewer",
  api_service: "API service",
};

export const ACCOUNT_KIND_LABEL: Record<string, string> = {
  customer: "Customer",
  internal: "Internal",
  sandbox: "Sandbox",
  operator: "Operator",
};

export const CONNECTION_STATUS_LABEL: Record<string, string> = {
  connected: "Connected",
  syncing: "Syncing",
  disconnected: "Disconnected",
  error: "In error",
  pending: "Waiting to connect",
};

/** "zoho_inventory" → "Zoho inventory": a readable name for a code with no label of its own. */
export function humanize(code: string): string {
  const words = code.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The label for a code, or the code made readable when the table has no entry. */
export function labelFor(table: Record<string, string>, code: string): string {
  return table[code] ?? humanize(code);
}

export const INDUSTRY_CODES = Object.keys(INDUSTRY_THEME) as IndustryCode[];

export function industryLabel(code: string | null): string {
  if (!code) return "Not set";
  return INDUSTRY_THEME[code as IndustryCode]?.display ?? code;
}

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

export const INDUSTRY_CODES = Object.keys(INDUSTRY_THEME) as IndustryCode[];

export function industryLabel(code: string | null): string {
  if (!code) return "Not set";
  return INDUSTRY_THEME[code as IndustryCode]?.display ?? code;
}

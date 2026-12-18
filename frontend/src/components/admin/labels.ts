import type { ComponentStatus, PlatformRole } from "@/api/admin";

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

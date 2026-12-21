import { isAxiosError } from "axios";
import { apiClient } from "./client";

export type PlatformRole = "support" | "admin" | "super_admin";

export interface AdminMe {
  user_id: string;
  email: string;
  full_name: string;
  role: PlatformRole;
  permissions: string[];
  mfa_required: boolean;
  mfa_satisfied: boolean;
  environment: string;
  git_sha: string | null;
}

// ---- Shared ----------------------------------------------------------------

export type BadgeLevel = "red" | "yellow" | "green";
export type ComponentStatus = "ok" | "degraded" | "down" | "not_configured";
export type OverallStatus = "ok" | "degraded" | "down";
export type ApiWindow = "1h" | "24h" | "7d";
export type ActivityBucket = "7d" | "30d" | "dormant" | "never";
export type TenantKind = "customer" | "internal" | "sandbox";
export type CustomerSort = "health" | "name" | "last_login" | "last_data" | "last_forecast" | "created";
export type ModelStatus = "promoted" | "native" | "none";
export type AuditOutcome = "success" | "failure" | "denied";

export interface Reason {
  code: string;
  text: string;
}

export interface HealthBadge {
  level: BadgeLevel;
  label: string;
  reasons: Reason[];
}

export interface NotCounted {
  internal: number;
  sandbox: number;
}

export interface PlatformEvent {
  id: number;
  occurred_at: string;
  actor_user_id: string | null;
  actor_email: string | null;
  actor_role: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  tenant_id: string | null;
  outcome: string;
  detail: Record<string, unknown> | null;
  ip_address: string | null;
  user_agent: string | null;
  request_id: string | null;
}

// ---- Customers -------------------------------------------------------------

export interface CustomerRow {
  tenant_id: string;
  slug: string;
  display_name: string;
  account_kind: string;
  industry: string | null;
  status: string;
  created_at: string;
  onboarding_status: string | null;
  plan_id: string | null;
  plan_name: string | null;
  subscription_status: string | null;
  period_end: string | null;
  entitled: boolean;
  users_active: number | null;
  max_users: number | null;
  active_skus: number | null;
  max_skus: number | null;
  last_login_at: string | null;
  last_sale_at: string | null;
  last_forecast_at: string | null;
  model_status: ModelStatus;
  badge: HealthBadge;
  integrations_in_error: number;
  failed_jobs_24h: number;
  stale_jobs: number;
}

export interface CustomerList {
  items: CustomerRow[];
  total: number;
  page: number;
  page_size: number;
  not_counted: NotCounted;
  observed_at: string;
}

export interface CustomerListParams {
  q?: string;
  industry?: string;
  status?: string;
  plan?: string;
  health?: BadgeLevel;
  activity?: ActivityBucket;
  kind?: TenantKind;
  sort?: CustomerSort;
  page?: number;
  page_size?: number;
}

export interface SupportSession {
  session_id: string;
  tenant_id: string;
  reason: string;
  expires_at: string;
}

export interface SupportSessionEnded {
  session_id: string;
  tenant_id: string;
  ended_at: string;
}

export interface OpenSupportSessionBody {
  reason: string;
  duration_minutes?: number;
}

export interface TenantProfile {
  id: string;
  slug: string;
  display_name: string;
  account_kind: string;
  status: string;
  industry: string;
  tier: string;
  created_at: string;
  trial_ends_at: string | null;
  contract_ends_at: string | null;
  max_skus: number | null;
  max_users: number | null;
  onboarding_status: string | null;
  onboarding_completed_at: string | null;
}

export interface TenantDetail {
  profile: TenantProfile;
  summary: CustomerRow | null;
  summary_unavailable_reason: string | null;
  observed_at: string | null;
  support_session: SupportSession | null;
}

export interface Member {
  user_id: string;
  email: string;
  full_name: string | null;
  role: string;
  is_active: boolean;
  last_login_at: string | null;
  created_at: string;
}

export interface PendingInvite {
  invite_id: string;
  email: string;
  role: string;
  invitee_name: string | null;
  expires_at: string;
  created_at: string;
}

export interface TenantUsers {
  members: Member[];
  pending_invites: PendingInvite[];
}

export interface QualitySummary {
  score: number;
  grade: string;
  critical: number;
  warnings: number;
  issues_found: number;
}

export interface DataCoverage {
  active_skus: number;
  products: number;
  active_locations: number;
  sales_rows: number;
  first_sale_at: string | null;
  last_sale_at: string | null;
  weeks_covered: number | null;
  last_import_at: string | null;
  quality: QualitySummary | null;
  quality_unavailable_reason: string | null;
}

export interface Connection {
  connection_id: string;
  provider: string;
  status: string;
  last_sync_at: string | null;
  last_sync_status: string | null;
  error_code: string | null;
  status_changed_at: string | null;
  created_at: string;
  has_error_detail: boolean;
}

export interface SignalCount {
  signal_type: string;
  status: string;
  count: number;
}

export interface Signals {
  total: number;
  last_30d: number;
  last_arrival_at: string | null;
  by_type: SignalCount[];
}

export interface TenantAuditItem {
  audit_id: number;
  action: string;
  entity_type: string;
  entity_id: string | null;
  user_email: string | null;
  occurred_at: string;
  has_values: boolean;
}

export interface TenantAuditPage {
  items: TenantAuditItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface TenantAuditParams {
  action?: string;
  page?: number;
  page_size?: number;
}

// ---- Gated: need the caller's own support session ---------------------------

export interface QualityFinding {
  key: string;
  label: string;
  severity: "critical" | "warning" | "info";
  count: number;
  why_it_matters: string;
  how_to_fix: string;
  sample?: Record<string, unknown>[];
  autofix?: string | null;
  [extra: string]: unknown;
}

export interface DataQualityReport {
  industry: string;
  health_score: number;
  grade: string;
  checks_run: number;
  issues_found: number;
  critical: number;
  warnings: number;
  fixable_automatically: string[];
  findings: QualityFinding[];
  generated_at: string;
  [extra: string]: unknown;
}

export interface AdminSku {
  sku_id: string;
  sku_code: string;
  product_name: string | null;
  category: string | null;
  is_active: boolean;
  created_at: string;
}

export interface SkuPage {
  items: AdminSku[];
  total: number;
}

export interface ImportItem {
  audit_id: number;
  action: string;
  user_email: string | null;
  occurred_at: string;
  detail: Record<string, unknown>;
}

export interface ImportPage {
  items: ImportItem[];
  total: number;
}

export interface PageParams {
  page?: number;
  page_size?: number;
}

export interface SkuParams extends PageParams {
  q?: string;
}

export interface IntegrationErrorDetail {
  connection_id: string;
  provider: string;
  error_code: string | null;
  error_message: string | null;
  status_changed_at: string | null;
}

export interface TenantAuditDetail {
  audit_id: number;
  action: string;
  entity_type: string;
  entity_id: string | null;
  user_email: string | null;
  occurred_at: string;
  old_value: Record<string, unknown> | unknown[] | null;
  new_value: Record<string, unknown> | unknown[] | null;
  request_id: string | null;
}

// ---- Overview, search, notifications, health, audit ------------------------

export interface DueTenant {
  tenant_id: string;
  display_name: string;
  slug: string;
  due_at: string | null;
}

export interface ManualContract {
  tenant_id: string;
  display_name: string;
  contract_reference: string;
  period_end: string | null;
}

export interface IntegrationError {
  tenant_id: string;
  display_name: string;
  provider: string;
  error_code: string | null;
  since: string | null;
}

export interface HealthStripItem {
  key: string;
  name: string;
  status: ComponentStatus;
}

export interface CustomerAction {
  tenant_id: string;
  display_name: string | null;
  action: string;
  entity_type: string | null;
  occurred_at: string;
}

export interface Overview {
  observed_at: string;
  customers: { total: number; active: number; on_trial: number; suspended: number; archived: number };
  not_counted: NotCounted;
  signups_30d: { day: string; count: number }[];
  trials_ending_7d: DueTenant[];
  past_due: DueTenant[];
  mrr: { amount_cents: number; currency: "INR"; subscriptions_counted: number };
  manual_contracts: ManualContract[];
  cancellations_this_month: number;
  activity: { last_7d: number; last_30d: number; dormant: number; never: number };
  forecast_runs_today: { forecast: number; hybrid: number };
  failed_runs_24h: number;
  jobs: { pending: number; stale: number };
  jobs_truncated: boolean;
  models: { promoted: number; native: number; none: number };
  integrations_in_error: IntegrationError[];
  integrations_in_error_total: number;
  health_strip: HealthStripItem[];
  platform_events: PlatformEvent[];
  customer_actions: CustomerAction[];
}

export interface SearchResult {
  kind: "tenant" | "user";
  id: string;
  tenant_id: string;
  label: string;
  secondary: string | null;
  href: string;
}

export interface Notification {
  id: string;
  severity: "critical" | "warning" | "info";
  title: string;
  href: string;
  occurred_at: string | null;
}

export interface Notifications {
  items: Notification[];
  attention: number;
  observed_at: string;
}

export interface HealthComponent {
  key: string;
  name: string;
  status: ComponentStatus;
  reason: string;
  latency_ms: number | null;
  checked_at: string;
}

export interface HealthReport {
  overall: OverallStatus;
  components: HealthComponent[];
  checked_at: string;
}

export interface ApiMetricsPoint {
  start: string;
  requests: number;
  errors_5xx_rate: number;
  p50_ms: number | null;
  p95_ms: number | null;
}

export interface ApiMetricsGroup {
  route_group: string;
  requests: number;
  errors_5xx: number;
  p95_ms: number | null;
}

export interface ApiMetrics {
  window: ApiWindow;
  step_minutes: number;
  points: ApiMetricsPoint[];
  by_group: ApiMetricsGroup[];
  estimated: boolean;
  observed_at: string;
}

export interface PlatformAuditPage {
  items: PlatformEvent[];
  total: number;
  page: number;
  page_size: number;
  observed_at: string;
}

export interface AuditParams {
  actor?: string;
  action?: string;
  tenant?: string;
  outcome?: AuditOutcome;
  from?: string;
  to?: string;
  page?: number;
  page_size?: number;
}

export type CustomerTab =
  | "users" | "data" | "integrations" | "signals" | "audit"
  // Gated: each needs the caller's own support session.
  | "quality" | "skus" | "imports" | "integration_error" | "audit_entry";

// ---- Errors ----------------------------------------------------------------

export type AdminFailure =
  | { kind: "unavailable"; reason: string }
  | { kind: "support_session_required" }
  | { kind: "mfa_required" }
  | { kind: "not_found" }
  | { kind: "other"; message: string };

const NO_ANSWER = "The server did not answer. Try again in a moment.";

function detailText(detail: unknown): string | null {
  if (typeof detail === "string" && detail.trim()) return detail;
  if (Array.isArray(detail)) {
    const first = detail[0] as { msg?: unknown } | undefined;
    if (first && typeof first.msg === "string") return first.msg;
  }
  return null;
}

/** Turns a failed console request into the one case the page has to handle. */
export function classifyAdminError(error: unknown): AdminFailure {
  if (!isAxiosError(error) || !error.response) return { kind: "other", message: NO_ANSWER };
  const { status } = error.response;
  const body = (error.response.data ?? {}) as { detail?: unknown; reason?: unknown; code?: unknown };
  const detail = detailText(body.detail);
  if (status === 503) {
    const reason = typeof body.reason === "string" && body.reason ? body.reason : detail;
    return { kind: "unavailable", reason: reason ?? NO_ANSWER };
  }
  if (status === 403 && body.code === "support_session_required") return { kind: "support_session_required" };
  if (status === 403 && body.code === "mfa_required") return { kind: "mfa_required" };
  if (status === 404) return { kind: "not_found" };
  return { kind: "other", message: detail ?? NO_ANSWER };
}

// ---- Client ----------------------------------------------------------------

type Params = object;

/** Leaves out undefined (and empty-string) values so they never reach the query string. */
function clean<T extends Params>(params: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== undefined && value !== ""),
  ) as Partial<T>;
}

const read = <T>(url: string, signal?: AbortSignal) =>
  apiClient.get<T>(url, { signal }).then((r) => r.data);

const readWith = <T>(url: string, params: Params, signal?: AbortSignal) =>
  apiClient.get<T>(url, { params: clean(params), signal }).then((r) => r.data);

const tenant = (id: string) => `/admin/tenants/${encodeURIComponent(id)}`;

export const adminKeys = {
  me: ["admin", "me"] as const,
  overview: ["admin", "overview"] as const,
  customers: (params: CustomerListParams) => ["admin", "customers", params] as const,
  customer: (id: string) => ["admin", "customer", id] as const,
  customerTab: (id: string, tab: CustomerTab, params: Params = {}) =>
    ["admin", "customer", id, tab, params] as const,
  search: (q: string) => ["admin", "search", q] as const,
  notifications: ["admin", "notifications"] as const,
  health: ["admin", "health"] as const,
  apiMetrics: (window: ApiWindow) => ["admin", "health", "api", window] as const,
  audit: (params: AuditParams) => ["admin", "audit", params] as const,
  support: (id: string) => ["admin", "customer", id, "support"] as const,
};

export const adminApi = {
  me: (signal?: AbortSignal) => apiClient.get<AdminMe>("/admin/me", { signal }).then((r) => r.data),
  recordSignIn: () => apiClient.post<{ recorded_at: string }>("/admin/session").then((r) => r.data),

  overview: (signal?: AbortSignal) => read<Overview>("/admin/overview", signal),
  customers: (params: CustomerListParams, signal?: AbortSignal) =>
    readWith<CustomerList>("/admin/tenants", params, signal),
  customer: (id: string, signal?: AbortSignal) => read<TenantDetail>(tenant(id), signal),
  customerUsers: (id: string, signal?: AbortSignal) => read<TenantUsers>(`${tenant(id)}/users`, signal),
  customerData: (id: string, signal?: AbortSignal) => read<DataCoverage>(`${tenant(id)}/data`, signal),
  customerIntegrations: (id: string, signal?: AbortSignal) =>
    read<Connection[]>(`${tenant(id)}/integrations`, signal),
  customerSignals: (id: string, signal?: AbortSignal) => read<Signals>(`${tenant(id)}/signals`, signal),
  customerAudit: (id: string, params: TenantAuditParams, signal?: AbortSignal) =>
    readWith<TenantAuditPage>(`${tenant(id)}/audit`, params, signal),

  search: (q: string, signal?: AbortSignal) => readWith<{ results: SearchResult[] }>("/admin/search", { q }, signal),
  notifications: (signal?: AbortSignal) => read<Notifications>("/admin/notifications", signal),
  health: (signal?: AbortSignal) => read<HealthReport>("/admin/health", signal),
  apiMetrics: (window: ApiWindow, signal?: AbortSignal) =>
    readWith<ApiMetrics>("/admin/metrics/api", { window }, signal),
  audit: (params: AuditParams, signal?: AbortSignal) =>
    readWith<PlatformAuditPage>("/admin/audit", params, signal),

  activeSupportSession: (id: string, signal?: AbortSignal) =>
    read<{ session: SupportSession | null }>(`${tenant(id)}/support-sessions/active`, signal),
  openSupportSession: (id: string, body: OpenSupportSessionBody) =>
    apiClient.post<SupportSession>(`${tenant(id)}/support-sessions`, body).then((r) => r.data),
  endSupportSession: (sessionId: string) =>
    apiClient
      .post<SupportSessionEnded>(`/admin/support-sessions/${encodeURIComponent(sessionId)}/end`)
      .then((r) => r.data),

  dataQuality: (id: string, signal?: AbortSignal) => read<DataQualityReport>(`${tenant(id)}/data/quality`, signal),
  skus: (id: string, params: SkuParams, signal?: AbortSignal) =>
    readWith<SkuPage>(`${tenant(id)}/data/skus`, params, signal),
  imports: (id: string, params: PageParams, signal?: AbortSignal) =>
    readWith<ImportPage>(`${tenant(id)}/data/imports`, params, signal),
  integrationError: (id: string, connectionId: string, signal?: AbortSignal) =>
    read<IntegrationErrorDetail>(
      `${tenant(id)}/integrations/${encodeURIComponent(connectionId)}/error`,
      signal,
    ),
  auditEntry: (id: string, auditId: number, signal?: AbortSignal) =>
    read<TenantAuditDetail>(`${tenant(id)}/audit/${auditId}`, signal),
};

import type { Connection, CustomerRow, Member, PendingInvite, Signals, TenantDetail, TenantProfile } from "@/api/admin";

export const TENANT_ID = "11111111-1111-4111-8111-111111111111";

export function profile(overrides: Partial<TenantProfile> = {}): TenantProfile {
  return {
    id: TENANT_ID,
    slug: "acme-apparel",
    display_name: "Acme Apparel",
    account_kind: "customer",
    status: "active",
    industry: "fashion",
    tier: "growth",
    created_at: "2026-10-01T00:00:00Z",
    trial_ends_at: null,
    contract_ends_at: null,
    max_skus: 500,
    max_users: 10,
    onboarding_status: "complete",
    onboarding_completed_at: "2026-10-03T09:30:00Z",
    ...overrides,
  };
}

export function summary(overrides: Partial<CustomerRow> = {}): CustomerRow {
  return {
    tenant_id: TENANT_ID,
    slug: "acme-apparel",
    display_name: "Acme Apparel",
    account_kind: "customer",
    industry: "fashion",
    status: "active",
    created_at: "2026-10-01T00:00:00Z",
    onboarding_status: "complete",
    plan_id: "growth_monthly",
    plan_name: "Growth",
    subscription_status: "active",
    period_end: "2027-01-01T00:00:00Z",
    entitled: true,
    users_active: 3,
    max_users: 10,
    active_skus: 120,
    max_skus: 500,
    last_login_at: "2026-12-18T12:00:00Z",
    last_sale_at: "2026-12-16T00:00:00Z",
    last_forecast_at: "2026-12-17T06:00:00Z",
    model_status: "native",
    badge: { level: "green", label: "Healthy", reasons: [] },
    integrations_in_error: 0,
    failed_jobs_24h: 0,
    stale_jobs: 0,
    ...overrides,
  };
}

export function detail(overrides: Partial<TenantDetail> = {}): TenantDetail {
  return {
    profile: profile(),
    summary: summary(),
    summary_unavailable_reason: null,
    observed_at: "2026-12-18T14:05:00Z",
    support_session: null,
    ...overrides,
  };
}

export function member(overrides: Partial<Member> = {}): Member {
  return {
    user_id: "22222222-2222-4222-8222-222222222222",
    email: "owner@acme.example",
    full_name: "Asha Rao",
    role: "owner",
    is_active: true,
    last_login_at: "2026-12-18T12:00:00Z",
    created_at: "2026-10-01T00:00:00Z",
    ...overrides,
  };
}

export function invite(overrides: Partial<PendingInvite> = {}): PendingInvite {
  return {
    invite_id: "33333333-3333-4333-8333-333333333333",
    email: "buyer@acme.example",
    role: "analyst",
    invitee_name: null,
    expires_at: "2026-12-25T00:00:00Z",
    created_at: "2026-12-18T00:00:00Z",
    ...overrides,
  };
}

export function connection(overrides: Partial<Connection> = {}): Connection {
  return {
    connection_id: "44444444-4444-4444-8444-444444444444",
    provider: "shopify",
    status: "connected",
    last_sync_at: "2026-12-18T10:00:00Z",
    last_sync_status: "success",
    error_code: null,
    status_changed_at: "2026-11-01T00:00:00Z",
    created_at: "2026-11-01T00:00:00Z",
    has_error_detail: false,
    ...overrides,
  };
}

export function signals(overrides: Partial<Signals> = {}): Signals {
  return {
    total: 14,
    last_30d: 5,
    last_arrival_at: "2026-12-15T08:00:00Z",
    by_type: [
      { signal_type: "promotion", status: "active", count: 9 },
      { signal_type: "promotion", status: "expired", count: 3 },
      { signal_type: "stockout", status: "active", count: 2 },
    ],
    ...overrides,
  };
}

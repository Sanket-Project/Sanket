import { expect, test, type Page } from "@playwright/test";

const scope = { tenant_id: "release-a", industry: "fashion" };
const observedAt = "2026-11-19T06:45:00Z";
const candidate = {
  id: "training-17", kind: "train", version: "candidate-17", created_at: observedAt, horizon_weeks: 13, trained_through: "2026-11-09",
  report: {
    promotable: true, status: "passed", checkpoints: { chronos2: "chronos-abc" },
    windows: { fit: ["2025-01-06", "2025-06-02"], calibration: ["2025-09-01"], holdout: ["2026-01-05", "2026-04-06"] },
    cohort_size: 40, nominal_coverage: 0.8,
    baseline: { rows: 560, coverage: 0.78, pinball: 3.2, inventory_cost: 24, holding_cost: 11, stockout_cost: 13 },
    calibrated: { rows: 560, coverage: 0.81, pinball: 2.95, inventory_cost: 22, holding_cost: 11, stockout_cost: 11 },
    gate: [{ requirement: "Empirical coverage", passed: true, detail: "81% measured" }],
    cost_assumptions: { currency: "INR", holding_per_unit_week: 1, stockout_per_unit: 9, lead_time_weeks: 1, opening_stock: 0 },
  },
};

function workspaceResponse(path: string) {
  if (path.endsWith("/billing/subscription")) return { status: "active" };
  if (path.endsWith("/decisions")) return { decisions: [] };
  if (path.endsWith("/onboarding/state")) return { status: "complete" };
  if (path.endsWith("/communications/preferences")) return { preferences: { language: "en" } };
  return {};
}

async function authenticate(page: Page, role: "owner" | "admin" | "viewer") {
  await page.addInitScript(({ role, tenant }) => {
    localStorage.setItem("sanket.dev.token", "fixture.e30.signature");
    localStorage.setItem("sanket.dev.session", JSON.stringify({
      user_id: `test-${role}`, tenant_id: tenant, active_industry: "fashion", role,
      email: "release-test@example.invalid", full_name: "Release test",
    }));
  }, { role, tenant: scope.tenant_id });
}

async function mockReleaseApi(page: Page, controls: { failFirstWrite?: boolean; denied?: boolean } = {}) {
  let activeVersion = "active-12";
  const posts: { path: string; body: unknown }[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (!path.includes("/release-admin/")) return route.fulfill({ json: workspaceResponse(path) });
    const endpoint = path.split("/release-admin/")[1];
    if (controls.denied) return route.fulfill({ status: 403, json: { detail: "Workspace owner or admin required" } });
    if (request.method() === "POST") {
      posts.push({ path: endpoint, body: request.postDataJSON() });
      if (controls.failFirstWrite && posts.length === 1) return route.fulfill({ status: 503, json: { detail: "Queue temporarily unavailable" } });
      if (endpoint === "promote") activeVersion = candidate.version;
      if (endpoint === "rollback") activeVersion = "active-12";
      return route.fulfill({ json: { active_version: activeVersion } });
    }
    const responses: Record<string, unknown> = {
      overview: {
        environment: "fixture", build_version: "test-build", observed_at: observedAt, scope,
        services: [{ name: "Forecast worker", status: "unavailable", observed_at: null, scope: "environment" }],
        queue: { queued: 3, running: 0, failed: 1 }, freshness: { history_through: "2026-11-16", sku_count: 57, availability_rows: 12, history_rows: 45 },
        active_version: activeVersion, previous_version: "previous-10", fallback: "Chronos-2", serving_horizon_weeks: 13,
      },
      models: { active_version: activeVersion, previous_version: "previous-10", candidates: [candidate], serving_horizon_weeks: 13 },
      jobs: { serving_horizon_weeks: 13, jobs: [{ id: "failed-job", kind: "train", status: "failed", created_at: observedAt, updated_at: observedAt, attempt: 1, horizon_weeks: 13, error_code: "worker_interrupted", artifact_version: null, report: null }] },
      lineage: { forecasts: [{ id: "forecast-8", created_at: observedAt, source: "tenant_hybrid", artifact_version: activeVersion, horizon_weeks: 13, validation_status: "validated" }], recommendations: [{ id: "plan-9", created_at: observedAt, forecast_run_id: "forecast-8", status: "pending" }] },
      audits: { audits: [{ id: "audit-5", created_at: observedAt, status: "failed", upload_bytes: 1120, elapsed_ms: 25, row_count: null, sku_count: null, error_code: "invalid_csv", report: null }] },
    };
    return route.fulfill({ json: responses[endpoint] ?? {} });
  });
  return posts;
}

test.beforeEach(async ({ page }) => {
  await page.route("https://fonts.googleapis.com/**", (route) => route.fulfill({ contentType: "text/css", body: "" }));
});

test("viewer cannot open release admin or discover it in Settings", async ({ page }) => {
  let requestedAdmin = false;
  await authenticate(page, "viewer");
  await page.route("**/api/v1/**", (route) => {
    requestedAdmin ||= route.request().url().includes("/release-admin/");
    return route.fulfill({ json: workspaceResponse(new URL(route.request().url()).pathname) });
  });
  // The old page now redirects to Settings > Administration, which a viewer is not offered.
  await page.goto("/workspace/admin", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/workspace\/settings\?tab=admin/);
  await expect(page.getByRole("tab", { name: "Profile" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Administration" })).toHaveCount(0);
  expect(requestedAdmin).toBe(false);
});

test("admin reads observations, queues a scoped job and inspects lineage and audits on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await authenticate(page, "admin");
  const posts = await mockReleaseApi(page);

  await page.goto("/workspace/settings?tab=admin", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Model releases" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Overview" })).not.toHaveCSS("padding-inline-start", "0px");
  await expect(page.getByRole("button", { name: "Refresh" })).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page.getByText("Chronos-2", { exact: true })).toBeVisible();
  await expect(page.getByText("Forecast worker", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Jobs" }).click();
  await expect(page.getByText("Worker interrupted")).toBeVisible();
  await page.getByRole("button", { name: "Queue training" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(posts).toEqual([{ path: "jobs", body: expect.objectContaining({ kind: "train", horizon_weeks: 13, idempotency_key: expect.any(String) }) }]);

  await page.getByRole("tab", { name: "Models" }).click();
  await expect(page.getByText("81%", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /promote/i })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /roll back/i })).toHaveCount(0);
  await page.getByRole("tab", { name: "Lineage" }).click();
  await expect(page.getByText("plan-9", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "CSV audits" }).click();
  await expect(page.getByText("Invalid CSV", { exact: true })).toBeVisible();
  expect(await page.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(390);
});

test("owner confirms promotion and rollback against the currently active version", async ({ page }) => {
  await authenticate(page, "owner");
  const posts = await mockReleaseApi(page);
  await page.goto("/workspace/admin?view=models", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/workspace\/settings\?tab=admin&view=models/);
  await expect(page.getByRole("tab", { name: "Administration" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Promote candidate" }).click();
  await expect(page.getByRole("dialog").getByText("active-12", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Roll back" }).click();
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(posts).toEqual([
    { path: "promote", body: expect.objectContaining({ version: candidate.version, expected_active_version: "active-12", idempotency_key: expect.any(String), reason: expect.any(String) }) },
    { path: "rollback", body: expect.objectContaining({ expected_active_version: candidate.version, idempotency_key: expect.any(String), reason: expect.any(String) }) },
  ]);
});

test("retries an uncertain job submission with the same key and clears revoked access", async ({ page }) => {
  await authenticate(page, "admin");
  const controls = { failFirstWrite: true, denied: false };
  const posts = await mockReleaseApi(page, controls);
  await page.goto("/workspace/admin?view=jobs", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Retry job" }).click();
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("The request could not be confirmed");
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(posts).toHaveLength(2);
  expect(posts[1]).toEqual(posts[0]);
  expect(posts[0]).toEqual({ path: "jobs/failed-job/retry", body: expect.objectContaining({ reason: "recover_failure" }) });

  controls.denied = true;
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByRole("heading", { name: "Release admin access required" })).toBeVisible();
  await expect(page.getByText("Worker interrupted")).toHaveCount(0);
});

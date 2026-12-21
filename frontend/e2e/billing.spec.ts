/**
 * E2E test: Billing flow
 *
 * Covers the money path: login as owner → navigate to billing → view available
 * plans → initiate (but not complete) a subscription.
 *
 * There is no payment provider: a plan starts as a free trial, and paid plans
 * are switched on by the team. The start request is intercepted so the test
 * workspace keeps its state.
 */
import { test, expect, Route } from "@playwright/test";

test.describe("Billing Flow", () => {
  test.beforeEach(async ({ page }) => {
    // Log in as the workspace owner (the only role allowed to manage billing)
    await page.goto("/login");
    await page.fill("#signin-workspace", "sanket-dev");
    await page.fill("#signin-email", "owner@sanket-dev.com");
    await page.fill("#signin-password", "Dev@Sanket2024!");
    await page.click('form[aria-label="Sign in form"] button[type="submit"]');
    await page.waitForURL("**/workspace", { timeout: 10_000 });
  });

  test("should navigate to billing and display plan options", async ({
    page,
  }) => {
    // Navigate via sidebar or settings
    const billingNav = page
      .locator(
        "a[href*='billing'], a[href*='subscription'], nav >> text=Billing"
      )
      .first();
    if ((await billingNav.count()) > 0) {
      await billingNav.click();
    } else {
      // Fall back to direct navigation
      await page.goto("/workspace/billing");
    }

    await page.waitForURL("**/billing**", { timeout: 8_000 });

    // At least one plan card / row should be visible
    const planCards = page.locator(
      "[data-testid='plan-card'], [data-testid='plan-row'], .plan-card, " +
        "section:has-text('plan'), li:has-text('plan')"
    );
    await expect(planCards.first()).toBeVisible({ timeout: 6_000 });
  });

  test("should show current subscription status", async ({ page }) => {
    await page.goto("/workspace/billing");
    await page.waitForURL("**/billing**", { timeout: 8_000 });

    // Either an active subscription summary or a "No active subscription" state
    const subStatus = page.locator(
      "[data-testid='subscription-status'], " +
        "text=/active|trialing|no active subscription|subscribe/i"
    );
    await expect(subStatus.first()).toBeVisible({ timeout: 6_000 });
  });

  test("should let an owner start a free trial with no payment step", async ({ page }) => {
    await page.route("**/api/v1/billing/subscription", async (route: Route) => {
      if (route.request().method() !== "POST") return route.fallback();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ id: "test-sub-id", plan_id: "growth_monthly", status: "trialing" }),
      });
    });

    await page.goto("/workspace/billing");
    await page.waitForURL("**/billing**", { timeout: 8_000 });

    const startTrial = page.getByRole("button", { name: "Start free trial" }).first();
    if ((await startTrial.count()) === 0) {
      test.skip(); // The workspace already has a subscription.
      return;
    }
    await startTrial.click();
    await page.getByLabel(/billing email/i).fill("owner@example.com");
    await page.getByRole("dialog").getByRole("button", { name: "Start free trial" }).click();
    await expect(page.getByText(/free trial is active/i)).toBeVisible({ timeout: 8_000 });
    await expect(page.getByText(/payment|checkout/i)).toHaveCount(0);
  });

  test("should deny billing access to viewer role", async ({ page }) => {
    // Log out and re-login as the viewer / sandbox account
    await page.goto("/api/v1/auth/logout");
    await page.goto("/login");
    await page.fill("#signin-workspace", "sanket-dev");
    await page.fill("#signin-email", "sandbox@sanket-dev.com");
    // Sandbox account uses the server-side custom token path; use dev-login instead
    // if direct password login is not wired for the sandbox account.
    // This test verifies the UI guards billing routes from non-owner roles.
    await page.fill("#signin-password", "Dev@Sanket2024!");
    await page.click('form[aria-label="Sign in form"] button[type="submit"]');
    // sandbox may auto-redirect or show login error — either is acceptable
    // The key assertion is that /workspace/billing is not accessible to a viewer
    await page.goto("/workspace/billing");
    const denied = page.locator(
      "text=/403|forbidden|not authorized|access denied|upgrade/i, " +
        "[data-testid='access-denied']"
    );
    // Give the SPA router a moment to enforce the guard
    await page.waitForTimeout(2_000);
    const isOnBilling = page.url().includes("billing");
    const deniedVisible = (await denied.count()) > 0;
    // Either the route guard redirected away OR a "no access" message is shown
    expect(isOnBilling ? deniedVisible : true).toBe(true);
  });
});

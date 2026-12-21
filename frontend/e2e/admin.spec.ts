import { expect, test, type Page, type TestInfo } from "@playwright/test";

// Run through backend/tests/admin_walk.py to provision the disposable API and users.
test.skip(!process.env.ADMIN_WALK, "Requires the isolated admin walk fixture");

async function login(page: Page, email = process.env.WALK_OPERATOR!) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(process.env.WALK_PASSWORD!);
  const me = page.waitForResponse(r => r.url().endsWith("/admin/me"));
  await page.getByRole("button", { name: "Sign in" }).click();
  return (await me).status();
}

async function capture(page: Page, info: TestInfo, label: string) {
  await expect(page.locator("h1").first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth),
    { message: label }).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.screenshot({ path: info.outputPath(label + ".png"), fullPage: true });
}

test("non-operator gets a 404", async ({ page }) => {
  expect(await login(page, process.env.WALK_UNPRIVILEGED!)).toBe(404);
  await expect(page.getByRole("heading", { name: /not found/i })).toBeVisible();
});

test("MFA gate redirects before showing customer data", async ({ page }) => {
  expect(await login(page)).toBe(200);
  await expect(page).toHaveURL(/admin\/security$/);
  await page.goto("/admin/customers");
  await expect(page).toHaveURL(/admin\/security$/);
  await expect(page.getByText(process.env.WALK_NAME!)).toHaveCount(0);
});

test("console pages and customer tabs fit at four widths", async ({ page }, info) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.name));
  page.on("response", r => {
    if (r.url().includes("/api/v1/admin/") && r.status() >= 400) errors.push(new URL(r.url()).pathname);
  });
  expect(await login(page)).toBe(200);
  const customer = "/admin/customers/" + process.env.WALK_CUSTOMER;
  for (const width of [390, 768, 1280, 1536]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["", "/health", "/security", "/audit", "/customers"]) {
      await page.goto("/admin" + path);
      await page.waitForLoadState("networkidle");
      await capture(page, info, width + (path.slice(1) || "overview"));
    }
    await page.goto(customer);
    await expect(page.getByRole("heading", { name: process.env.WALK_NAME! })).toBeVisible();
    const tabSlugs: Array<[string, string]> = [
      ["Overview", ""],
      ["Users", "/users"],
      ["Integrations", "/integrations"],
      ["Signals", "/signals"],
      ["Activity & audit", "/audit"],
      ["Data", "/data"],
    ];
    for (const [name, suffix] of tabSlugs) {
      const tab = page.getByRole("button", { name, exact: true });
      await tab.click();
      await expect(page).toHaveURL(new RegExp(`${customer}${suffix}$`));
      await page.waitForLoadState("networkidle");
      await capture(page, info, width + name);
    }
  }
  expect(errors).toEqual([]);
});

test("support expiry clears gated SKU data", async ({ page }) => {
  await page.clock.install();
  expect(await login(page)).toBe(200);
  await page.goto("/admin/customers/" + process.env.WALK_CUSTOMER + "/data");
  const sku = page.getByText("CANARY-SKU-NAME-0");
  await expect(sku).toHaveCount(0);
  await page.getByText(/Open a support session to see this customer's data/).click();
  await page.getByLabel(/Why do you need/).fill("Investigate the inventory import");
  await page.getByRole("button", { name: "Open support session" }).click();
  await page.getByRole("button", { name: "Open session" }).click();
  await expect(sku).toBeVisible();
  await page.clock.fastForward(61 * 60 * 1000);
  await expect(page.getByText("Support session ended")).toBeVisible();
  await expect(sku).toHaveCount(0);
});

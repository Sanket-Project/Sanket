import { expect, test, type Locator, type Page } from "@playwright/test";

/** True when an element's content fits without horizontal overflow. */
async function fits(locator: Locator) {
  return locator.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
}

/** True when the page itself never scrolls sideways. */
async function noPageOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
}

test.describe("quick actions trigger", () => {
  for (const width of [1440, 970, 862, 768]) {
    test(`search trigger is one line at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/e2e/review.html?screen=Dashboard&fixture=planning");
      const trigger = page.getByRole("button", { name: "Search or jump to" });
      await expect(trigger).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const box = await trigger.boundingBox();
      expect(box!.height).toBeLessThanOrEqual(44);
      expect(await fits(trigger)).toBe(true);
      // The label and the shortcut hint each stay on one line: count distinct line tops per text child.
      const lines = await trigger.evaluate((el) => Math.max(0, ...[...el.children].filter((c) => c.textContent?.trim()).map((c) => {
        const range = document.createRange();
        range.selectNodeContents(c);
        return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
      })));
      expect(lines).toBeLessThanOrEqual(1);
      expect(await noPageOverflow(page)).toBe(true);
    });
  }
});

test.describe("mobile drawer", () => {
  test("every navigation link can be reached at 375 × 812", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/e2e/review.html?screen=Dashboard&fixture=planning");
    await page.getByRole("button", { name: "Open navigation" }).click();
    const drawer = page.getByRole("complementary", { name: "Main navigation" });
    await expect(drawer.getByRole("navigation")).toBeVisible();
    // Open every folded group so each page's link is on screen somewhere.
    const folded = drawer.locator('button[aria-expanded="false"][aria-controls^="nav-"]');
    while (await folded.count()) await folded.first().click();
    const links = await drawer.getByRole("link").all();
    expect(links.length).toBeGreaterThan(10);
    for (const link of links) {
      await link.scrollIntoViewIfNeeded();
      await expect(link).toBeInViewport();
    }
    expect(await noPageOverflow(page)).toBe(true);
  });
});

test.describe("settings network", () => {
  for (const width of [1280, 970, 768, 375]) {
    test(`network selects keep one line at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/e2e/review.html?screen=Settings&fixture=planning");
      await page.getByRole("tab", { name: /Network/ }).click();
      const card = page.getByRole("main");
      await expect(card.getByRole("combobox", { name: "Supplied by for Bandra Flagship" })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      for (const select of await card.getByRole("combobox").all()) {
        if (!(await select.isVisible())) continue;
        const name = await select.getAttribute("aria-label");
        expect(await select.evaluate((el) => el.getBoundingClientRect().height), `${name} height`).toBeLessThanOrEqual(44);
        expect(await select.evaluate((el) => el.scrollHeight <= el.clientHeight + 1), `${name} wraps`).toBe(true);
      }
      expect(await noPageOverflow(page)).toBe(true);
    });
  }
});

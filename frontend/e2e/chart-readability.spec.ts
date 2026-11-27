import { test, expect } from "@playwright/test";

for (const width of [390, 1280]) {
  for (const dark of [false, true]) {
    test(`readable dashboard charts ${width}px ${dark ? "dark" : "light"}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto("/e2e/review.html?screen=Dashboard&fixture=planning");
      await expect(page.getByRole("group", { name: "Sales (before returns)" })).toHaveCount(0);
      await expect(page.getByRole("group", { name: "Items sold" })).toHaveCount(0);
      await expect(page.getByRole("combobox", { name: "Dashboard date range" })).toHaveCount(0);
      const groups = page.getByRole("group", { name: "Headline figures" }).getByRole("group");
      await expect(groups).toHaveCount(4);
      await expect(groups.nth(0)).toHaveAttribute("aria-label", "Expected demand");
      await expect(groups.nth(1)).toHaveAttribute("aria-label", "Stockout risk");
      await expect(groups.nth(2)).toHaveAttribute("aria-label", "Orders due");
      await expect(groups.nth(3)).toHaveAttribute("aria-label", "Revenue at risk");
      const headings = await page.locator("#main-content h2, #main-content h3").allTextContents();
      const positions = ["Forecast snapshot", "Best selling products", "Buy plan", "Review demand and stock", "Inventory snapshot", "Data health"]
        .map(title => headings.indexOf(title));
      expect(positions.every(position => position >= 0)).toBe(true);
      expect(positions).toEqual([...positions].sort((a, b) => a - b));
      const forecast = page.getByRole("heading", { name: "Forecast snapshot" }).locator("xpath=ancestor::section[1]");
      const plot = forecast.locator("[data-chart-type]");
      await expect(plot).toBeVisible();
      const cardBox = await forecast.boundingBox();
      const plotBox = await plot.boundingBox();
      expect(plotBox!.width / cardBox!.width).toBeGreaterThan(0.8);
      expect(plotBox!.height).toBeGreaterThanOrEqual(280);
      await expect(forecast.getByText("Future estimates", { exact: true })).toBeVisible();
      await expect(forecast.getByText(/Estimates start \d/)).toBeVisible();
      await expect(forecast.getByText(/In the week of \d/)).toBeVisible();
      await forecast.getByRole("combobox", { name: "Forecast chart type" }).selectOption("bar");
      await expect(forecast.locator(".recharts-bar-rectangle path").first()).toBeVisible();
      await expect(forecast.locator(".recharts-errorBars").first()).toBeAttached();
      const ticks = (await forecast.locator(".recharts-yAxis .recharts-cartesian-axis-tick-value").allTextContents()).map(value => Number(value.replaceAll(",", "")));
      expect(ticks[0]).toBe(0);
      expect(new Set(ticks.slice(1).map((value, index) => value - ticks[index])).size).toBe(1);
      await expect(page.getByRole("group", { name: "Busiest day" })).toHaveCount(0);
      await expect(page.getByRole("group", { name: "Data readiness" })).toHaveCount(0);
      await expect(page.getByRole("link", { name: "3 low-confidence SKUs" })).toBeVisible();
      await expect(page.getByTestId("sparkline")).toHaveCount(0);
      if (dark) {
        await page.getByRole("button", { name: "Open profile menu" }).click();
        await page.getByRole("button", { name: "Switch to dark mode" }).click();
        await page.keyboard.press("Escape");
      }
      expect(await page.evaluate(() => {
        const main = document.getElementById("main-content")!;
        return main.scrollWidth <= main.clientWidth && document.documentElement.scrollWidth <= innerWidth;
      })).toBe(true);
      await forecast.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `../docs/audit/2026-11-02-dashboard-forecast-first/forecast-${width}-${dark ? "dark" : "light"}.png` });
      await page.getByRole("heading", { level: 1, name: "Dashboard", exact: true }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `../docs/audit/2026-11-02-dashboard-forecast-first/dashboard-${width}-${dark ? "dark" : "light"}.png` });
    });
  }
}

for (const width of [390, 1280]) {
  test(`dashboard prioritizes honest unavailable states at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/e2e/review.html?screen=Dashboard&fixture=unavailable");
    await expect(page.getByRole("group", { name: "Orders due" })).toContainText("Unavailable");
    await expect(page.getByRole("group", { name: "Stockout risk" })).toContainText("Unavailable");
    await expect(page.getByText("Stock coverage unavailable. Open inventory to retry.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Data readiness unavailable" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Data warnings: Unavailable" })).toBeVisible();
    await expect(page.getByText(/Forecast service unavailable/)).toBeVisible();
    expect(await page.locator("#main-content").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.getByRole("heading", { level: 1, name: "Dashboard", exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../docs/audit/2026-11-02-dashboard-forecast-first/unavailable-${width}.png` });
  });
}

for (const width of [390, 1280]) {
  test(`sales chart explains completed and partial periods at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/e2e/review.html?screen=SalesAnalytics&fixture=planning");
    const chart = page.getByRole("figure", { name: "Sales over time" });
    await expect(chart.getByText(/Sales rose 28.6%/)).toBeVisible();
    await expect(chart.getByText("Latest completed month · 1 Sep 2026")).toBeVisible();
    await expect(chart.getByText("Current month · incomplete")).toBeVisible();
    // The fixture's best month is also its latest, so this figure appears in both tiles.
    await expect(chart.getByText("₹18,000", { exact: true })).toHaveCount(2);
    await expect(chart.locator(".recharts-xAxis").getByText("Oct 26", { exact: true })).toHaveCount(1);
    await expect(page.getByText(/The faded month is still being recorded/)).toBeVisible();
    await chart.getByRole("combobox", { name: "Sales chart type" }).selectOption("bar");
    await expect(chart.locator(".recharts-bar-rectangle path").first()).toBeVisible();
    const locations = page.getByRole("region", { name: "Sales by location" });
    await locations.getByRole("combobox", { name: "Location chart type" }).selectOption("donut");
    await expect(locations.getByRole("list", { name: "Chart labels" })).toContainText("Review North · 50%");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await chart.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `../docs/audit/2026-10-30-chart-readability/sales-${width}-light.png` });
  });
}

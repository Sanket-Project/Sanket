/** Synthetic review fixtures only: no workspace data is read or changed. */
import { expect, test } from "@playwright/test";

test("board, pop-up and warehouse views work together", async ({ page }) => {
  await page.goto("/e2e/review.html?screen=Forecasts&fixture=planning");
  await expect(page.getByRole("heading", { name: "Good", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Mid", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Low", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Why this advice\?/ }).first().click();
  const dialog = page.getByRole("dialog", { name: "Why order 140 units?" });
  await expect(dialog.getByText("How we got to this number")).toBeVisible();
  await expect(dialog.getByRole("row", { name: /Hyderabad/ })).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();

  await page.goto("/e2e/review.html?screen=SalesAnalytics&fixture=planning");
  const selector = page.getByRole("radiogroup", { name: "Show sales for" });
  await selector.getByRole("radio", { name: "Review North" }).click();
  await page.getByRole("button", { name: "Show SKUs sold at Review North" }).click();
  await expect(page.getByRole("table", { name: "SKUs sold at Review North" })).toContainText("Review linen shirt");

  await page.goto("/e2e/review.html?screen=Inventory&fixture=planning");
  await expect(page.getByRole("region", { name: "Stock by warehouse" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Warangal" })).toBeVisible();
});

test("the board fits a phone without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/e2e/review.html?screen=Forecasts&fixture=planning");
  await expect(page.getByRole("heading", { name: "Good", exact: true })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

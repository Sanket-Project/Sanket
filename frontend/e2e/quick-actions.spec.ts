import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 941 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/e2e/review.html?screen=Dashboard&fixture=planning");
  await expect(page.getByRole("region", { name: "What we predict" })).toBeVisible();
});

test("Ctrl K opens quick actions and Enter follows the active page", async ({ page }) => {
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Quick actions" });
  await expect(dialog).toBeVisible();
  await page.keyboard.type("shortage");
  await expect(dialog.getByRole("option", { name: /Shortage alerts/ })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
});

test("searching finds SKUs by their product's name", async ({ page }) => {
  await page.keyboard.press("Control+k");
  await page.keyboard.type("linen");
  const dialog = page.getByRole("dialog", { name: "Quick actions" });
  await expect(dialog.getByRole("group", { name: "SKUs" }).getByRole("option")).toHaveCount(3);
  await expect(dialog.getByRole("group", { name: "Products" }).getByRole("option", { name: /Review linen shirt/ })).toBeVisible();
});

test("Escape closes quick actions and returns focus to where it was", async ({ page }) => {
  const profile = page.getByRole("button", { name: "Open profile menu" });
  await profile.focus();
  await page.keyboard.press("Control+k");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Quick actions" })).toBeHidden();
  await expect(profile).toBeFocused();
});

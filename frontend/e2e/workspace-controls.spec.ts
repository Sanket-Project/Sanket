import { test, expect } from "@playwright/test";

for (const width of [375, 1280]) {
  for (const dark of [false, true]) {
    test(`workspace header and profile fit ${width}px in ${dark ? "dark" : "light"}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/e2e/review.html?screen=ChartReview");
      await expect(page.getByRole("banner").getByText("Fashion & Apparel")).toBeVisible();
      await expect(page.getByRole("button", { name: "Open notifications" })).toHaveCount(0);
      if (width < 1024) await page.getByRole("button", { name: "Open navigation" }).click();
      await expect(page.locator('aside[aria-label="Main navigation"]').getByText("Workspace", { exact: true })).toHaveCount(0);
      if (width < 1024) await page.locator('aside[aria-label="Main navigation"]').getByRole("button", { name: "Close navigation" }).click();
      const heading = page.getByRole("heading", { name: "Synthetic chart acceptance fixture" });
      await expect(heading).toHaveCSS("letter-spacing", "normal");
      expect(await heading.evaluate(element => getComputedStyle(element).fontFamily)).toContain("DM Sans");
      const profile = page.getByRole("button", { name: "Open profile menu" });
      await profile.click();
      if (dark) await page.getByRole("button", { name: "Switch to dark mode" }).click();
      await expect(page.getByRole("button", { name: dark ? "Switch to light mode" : "Switch to dark mode" })).toBeVisible();
      await page.getByRole("button", { name: "Open notifications" }).click();
      await expect(page.getByText("Alerts unavailable", { exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `../docs/audit/2026-10-30-workspace-controls/profile-${dark ? "dark" : "light"}-${width}.png` });
      await page.keyboard.press("Escape");
      await expect(page.getByRole("button", { name: "Open notifications" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(profile).toBeFocused();
    });
  }
}

for (const dark of [false, true]) {
  test(`select labels and arrows are centered in ${dark ? "dark" : "light"} mode`, async ({ page }) => {
    await page.route("**/__controls-review", route => route.fulfill({ contentType: "text/html", body: `<!doctype html><html class="${dark ? "dark" : ""}"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module">
      import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type; window.__vite_plugin_react_preamble_installed__ = true;
      await import('/e2e/controls-harness.tsx');
    </script></body></html>` })) ;
    await page.goto("/__controls-review");
    for (const size of ["sm", "md"]) {
      const select = page.getByRole("combobox", { name: size, exact: true });
      await expect(select).toBeVisible();
      const geometry = await select.evaluate(element => {
        const style = getComputedStyle(element);
        const arrow = getComputedStyle(element, "::picker-icon");
        const text = document.createRange();
        text.selectNodeContents(element.querySelector("selectedcontent") ?? element.querySelector("option")!);
        const svg = element.parentElement!.querySelectorAll("svg").length;
        return { display: style.display, align: style.alignItems, svg, arrowTop: arrow.top, arrowHeight: arrow.height, height: element.clientHeight };
      });
      expect(geometry.svg).toBe(0);
      expect(geometry.display).toBe("inline-flex");
      expect(geometry.align).toBe("center");
      await select.selectOption("week");
    }
    const forecast = page.getByRole("combobox", { name: "Forecast chart type" });
    await forecast.selectOption("bar");
    await expect(page.locator(".recharts-bar-rectangle path").first()).toBeVisible();
    await expect(page.locator(".recharts-yAxis").getByText("0", { exact: true })).toBeVisible();
    await forecast.selectOption("area");
    await expect(page.locator(".recharts-area-area").last()).toBeVisible();
    await page.getByRole("combobox", { name: "Branch chart type" }).selectOption("donut");
    await expect(page.locator(".recharts-pie-sector")).toHaveCount(6);
    const sliceColors = await page.locator(".recharts-pie-sector path").evaluateAll(elements => elements.map(element => getComputedStyle(element).fill));
    expect(new Set(sliceColors).size).toBe(6);
    await page.reload();
    await expect(forecast).toHaveValue("area");
    await expect(page.getByRole("combobox", { name: "Branch chart type" })).toHaveValue("donut");
    await page.screenshot({ fullPage: true, path: `../docs/audit/2026-10-30-workspace-controls/select-${dark ? "dark" : "light"}.png` });
  });
}

import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Source-level assertions rather than a render. LandingPage is a large
 * marketing page built on scroll-linked framer-motion, an intro loader gated on
 * sessionStorage, and a background video — none of which behave in jsdom.
 * Rendering it would test the mocks. What matters here is which entry points
 * the page offers, what it claims, and that no nav link points at nothing.
 */
const page = readFileSync("src/pages/LandingPage.tsx", "utf8");

/** Every file that can render a landing section, so the anchor check sees them all. */
const SECTIONS_DIR = "src/pages/landing/sections";
const sectionSources = [
  readFileSync("src/pages/landing/LiveConsoleLanding.tsx", "utf8"),
  ...readdirSync(SECTIONS_DIR)
    .filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"))
    .map((f) => readFileSync(`${SECTIONS_DIR}/${f}`, "utf8")),
].join("\n");

describe("landing page", () => {
  it("offers all four public entry points", () => {
    for (const cta of [
      "Try Live Sandbox",
      "Create Workspace",
      "Request Enterprise Demo",
      "Sign in",
    ]) {
      expect(page).toContain(cta);
    }
  });

  it("routes Create Workspace to self-service signup", () => {
    expect(page).toContain("/login?mode=signup");
  });

  it("does not sell multi-tenancy as a differentiator", () => {
    expect(page).not.toMatch(/multi-tenant/i);
  });

  it("does not offer a Pricing link, because there is no pricing section", () => {
    expect(page).not.toMatch(/label:\s*"Pricing"/);
  });

  it("names no section anchor after content it does not contain", () => {
    // The reported defect: the header linked to #pricing, which was the id on a
    // statistics band, so the anchor scrolled to "5 INDUSTRIES SERVED".
    // Every nav id must exist as a section id somewhere on the page.
    // Both the header nav and the footer link lists. The footer was missed the
    // first time and still pointed at #pricing, #features, #architecture,
    // #testimonials and #about long after those sections were renamed or
    // deleted — the same defect, four more times over.
    const navIds = [
      ...[...page.matchAll(/\{\s*label:\s*"[^"]+",\s*id:\s*"([^"]+)"\s*\}/g)].map((m) => m[1]),
      ...[...page.matchAll(/goToSection\("([^"]+)"\)/g)].map((m) => m[1]),
    ];
    expect(navIds.length).toBeGreaterThan(0);
    const sectionIds = [
      ...page.matchAll(/id="([^"]+)"/g),
      ...sectionSources.matchAll(/id="([^"]+)"/g),
    ].map((m) => m[1]);
    for (const id of navIds) {
      expect(sectionIds, `nav links to #${id} but no section has that id`).toContain(id);
    }
  });

  it("quotes no forecast accuracy figure nobody measured", () => {
    // Audit 2026-11-16: the console mock showed "Forecast accuracy 89.9%" while
    // the engine section promises accuracy is measured, not asserted.
    expect(`${page}
${sectionSources}`).not.toMatch(/accura\w*["',:\s]+value:\s*"\d+(\.\d+)?%"/i);
    expect(`${page}
${sectionSources}`).not.toMatch(/\d+(\.\d+)?%\s+(forecast\s+)?accura/i);
  });

  it("carries no hidden landing variants", () => {
    expect(page).not.toMatch(/VITE_LEGACY_LANDING/);
    expect(page).not.toMatch(/VITE_LANDING_CONCEPT/);
    expect(page).not.toMatch(/ModelsDisagreeLanding/);
  });
});

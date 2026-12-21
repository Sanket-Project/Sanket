// @vitest-environment node
// Runs scripts/check-admin-chunk.mjs against small fake builds. The check
// guards the customer bundle: it must fail whenever it cannot prove the
// platform console stayed out of the entry files, never pass by default.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../scripts/check-admin-chunk.mjs", import.meta.url));
const MARKER = "sanket-platform-admin-console";
const made: string[] = [];

function fakeBuild(indexHtml: string, assets: Record<string, string>) {
  const dist = mkdtempSync(join(tmpdir(), "admin-chunk-"));
  made.push(dist);
  mkdirSync(join(dist, "assets"));
  writeFileSync(join(dist, "index.html"), indexHtml);
  for (const [name, body] of Object.entries(assets)) writeFileSync(join(dist, "assets", name), body);
  return dist;
}

function check(dist: string) {
  return spawnSync(process.execPath, [SCRIPT, dist], { encoding: "utf8" });
}

afterEach(() => {
  for (const dist of made.splice(0)) rmSync(dist, { recursive: true, force: true });
});

it("passes a root build whose entry holds no console code", () => {
  const dist = fakeBuild('<script type="module" src="/assets/index-a1.js"></script>', {
    "index-a1.js": "customer app",
    "AdminApp-b2.js": `console ${MARKER}`,
  });
  const run = check(dist);
  expect(run.status).toBe(0);
  expect(run.stdout).toContain("AdminApp-b2.js");
});

it("fails when console code is in the entry of a build served from a sub-folder", () => {
  const dist = fakeBuild('<script type="module" src="/app/assets/index-a1.js"></script>', {
    "index-a1.js": `customer app ${MARKER}`,
  });
  const run = check(dist);
  expect(run.status).toBe(1);
  expect(run.stderr).toContain("index-a1.js");
});

it("fails when index.html names no script it can check", () => {
  const dist = fakeBuild('<script type="module" src="https://cdn.example.com/entry.js"></script>', {
    "AdminApp-b2.js": `console ${MARKER}`,
  });
  const run = check(dist);
  expect(run.status).toBe(1);
  expect(run.stderr).toContain("no script");
});

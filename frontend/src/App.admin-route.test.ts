import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const app = readFileSync("src/App.tsx", "utf8");

it("loads the console as its own lazy chunk at /admin/*", () => {
  expect(app).toMatch(/const AdminApp = lazy\(\(\) => import\("@\/pages\/admin\/AdminApp"\)\)/);
  expect(app).toContain('path="/admin/*"');
});

it("never imports admin modules eagerly into the customer app", () => {
  expect(app).not.toMatch(/^import .*(pages|components)\/admin/m);
});

it("adds no console link to the customer navigation", () => {
  expect(readFileSync("src/config/navigation.ts", "utf8")).not.toMatch(/["']\/admin/);
});

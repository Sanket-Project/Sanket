// Fails the build check if the platform console leaks into the customer's eager bundle.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Usage: node scripts/check-admin-chunk.mjs [dist-dir]   (default: ../dist)
const MARKER = "sanket-platform-admin-console";
const dist = process.argv[2] ?? fileURLToPath(new URL("../dist/", import.meta.url));
const html = readFileSync(join(dist, "index.html"), "utf8");
// Vite prefixes asset URLs with its base path (VITE_BASE_PATH), so a build
// served from /app/ names /app/assets/x.js: match the assets/ part under any base.
const ASSET = /(?:^|\/)(assets\/[^"?#]+\.js)$/;
const urls = [
  ...[...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]),
  ...[...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+)"/g)].map((m) => m[1]),
];
const eager = new Set(urls.map((url) => url.match(ASSET)?.[1]).filter(Boolean));
if (!eager.size) {
  // Nothing to inspect means nothing was proven: refuse rather than pass.
  console.error(`index.html names no script under assets/ (found: ${urls.join(", ") || "none"}); cannot check the customer bundle.`);
  process.exit(1);
}
const leaked = [...eager].filter((file) => readFileSync(join(dist, file), "utf8").includes(MARKER));
const adminChunks = readdirSync(join(dist, "assets"))
  .filter((file) => file.endsWith(".js") && readFileSync(join(dist, "assets", file), "utf8").includes(MARKER));

if (leaked.length) {
  console.error(`Admin console code is in the customer entry bundle: ${leaked.join(", ")}`);
  process.exit(1);
}
if (!adminChunks.length) {
  console.error("No admin console chunk found. Did the build include src/pages/admin?");
  process.exit(1);
}
for (const file of adminChunks) {
  const kb = statSync(join(dist, "assets", file)).size / 1024;
  console.log(`admin chunk ${file}: ${kb.toFixed(1)} kB (not loaded by the customer app)`);
}
console.log(`eager customer files checked: ${eager.size}`);

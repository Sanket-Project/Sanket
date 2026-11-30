const decimal = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });
const percent = new Intl.NumberFormat("en-IN", { style: "percent", maximumFractionDigits: 1 });
const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });
const instant = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

export function displayNumber(value?: number | null, unit?: string | null) {
  return typeof value === "number" && Number.isFinite(value)
    ? `${decimal.format(value)}${unit ? ` ${unit}` : ""}`
    : null;
}

export function displayCoverage(value?: number | null) {
  return typeof value === "number" && Number.isFinite(value) ? percent.format(value) : null;
}

export function displayDate(value?: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return null;
  return value.length === 10 ? day.format(date) : `${instant.format(date)} UTC`;
}

export function displayCode(value?: string | null) {
  if (!value) return null;
  return value.replace(/_/g, " ").replace(/^([a-z])/, (first) => first.toUpperCase()).replace(/\bcsv\b/i, "CSV");
}

export function displayWindow(values: string | string[] | { start?: string; end?: string }) {
  if (typeof values === "string") return displayDate(values);
  const start = displayDate(Array.isArray(values) ? values[0] : values.start);
  const end = displayDate(Array.isArray(values) ? values.at(-1) : values.end);
  return start && end && start !== end ? `${start} to ${end}` : start ?? end;
}

/** What serves forecasts before any trained version is promoted. */
export const NO_TRAINED_MODEL = "Chronos zero-shot (no trained model yet)";

export function serviceNote(item: { name: string; status?: string | null }): string | null {
  return /worker$/i.test(item.name) && item.status === "unavailable" ? "Not running — jobs wait until it starts." : null;
}

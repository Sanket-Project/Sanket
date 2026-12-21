import type { PlanConfirmResult, UploadResult } from "@/api/integrations";
import type { ImportResult } from "@/components/ui/ImportModal";

/**
 * One reading of "how did this import go?" for every import path (page importers, the
 * Integrations uploader, Smart import). Built only from what the server reported after it
 * finished; nothing here guesses or rounds up to success.
 */
export type Outcome = "complete" | "partial" | "failed" | "nothing_new";

export interface OutcomeCounts {
  /** New records written. */
  created: number;
  /** Existing records changed or refreshed. */
  updated: number;
  /** Rows that were already in SANKET exactly as sent. */
  unchanged: number;
  /** Rows left out because they did not validate. */
  skipped: number;
  /** Rows the server refused while writing. */
  failed: number;
  productsCreated?: number;
}

export type CountLabels = Partial<Record<keyof OutcomeCounts, string>>;

export interface ImportSummary {
  outcome: Outcome;
  counts: OutcomeCounts;
  labels: CountLabels;
  errors: string[];
  warnings: string[];
  notes: string[];
  /** Rows left out on purpose before the server saw them (at review, or summary/total rows). */
  excluded?: number;
  /** The page that shows what was imported. */
  destination?: string;
}

export function importOutcome(c: OutcomeCounts): Outcome {
  const written = c.created + c.updated;
  if (written === 0) return c.unchanged > 0 ? "nothing_new" : "failed";
  return c.skipped + c.failed > 0 ? "partial" : "complete";
}

const zero: OutcomeCounts = { created: 0, updated: 0, unchanged: 0, skipped: 0, failed: 0 };
const n = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

export const IMPORT_DESTINATIONS = {
  sales: "/workspace/sales-analytics",
  inventory: "/workspace/inventory",
  products: "/workspace/products",
} as const;

function summary(counts: OutcomeCounts, labels: CountLabels, rest: Partial<ImportSummary> = {}): ImportSummary {
  return { outcome: importOutcome(counts), counts, labels, errors: [], warnings: [], notes: [], ...rest };
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * The Integrations uploader and onboarding (POST /integrations/upload). `leftOut` counts rows the
 * person excluded at review: they are never sent, so the server's counts cannot include them.
 */
export function summarizeUpload(r: UploadResult, leftOut = 0): ImportSummary {
  const extra = {
    errors: r.errors ?? [], warnings: r.warnings ?? [],
    ...(leftOut > 0 ? { excluded: leftOut, notes: [`${plural(leftOut, "row you left out at review was", "rows you left out at review were")} not imported.`] } : {}),
  };
  if (r.kind === "sales") {
    return summary(
      { ...zero, created: r.rows_inserted, updated: r.rows_updated, unchanged: r.rows_unchanged, skipped: r.rows_skipped },
      { created: "New sales rows", updated: "Corrected rows", unchanged: "Already imported" },
      { ...extra, destination: IMPORT_DESTINATIONS.sales },
    );
  }
  if (r.kind === "inventory") {
    return summary({ ...zero, created: r.inventory_rows, skipped: r.rows_skipped }, { created: "Stock positions saved" },
      { ...extra, destination: IMPORT_DESTINATIONS.inventory });
  }
  return summary(
    { ...zero, created: r.skus_created, updated: Math.max(0, r.rows_imported - r.skus_created), skipped: r.rows_skipped, productsCreated: r.products_created },
    { created: "New SKUs", updated: "Existing SKUs refreshed", productsCreated: "New products" },
    { ...extra, destination: IMPORT_DESTINATIONS.products },
  );
}

/**
 * The page importers (Products, SKUs, Inventory) post rows one by one: a duplicate comes back as
 * "skipped" and means the record already exists; `invalid` rows never left the browser.
 */
export function summarizeModalImport(r: ImportResult, invalid: number): ImportSummary {
  return summary(
    { ...zero, created: r.created, unchanged: r.skipped, skipped: invalid, failed: r.failed },
    { created: "Created", unchanged: "Already present", skipped: "Invalid rows skipped" },
    { errors: r.errors.map((e) => `${e.row["name"] || e.row["sku_code"] || e.row["external_id"] || "Row"}: ${e.reason}`) },
  );
}

/** Smart import: one file, possibly several destinations, written all or nothing. */
export function summarizePlan(r: PlanConfirmResult): ImportSummary {
  const d = r.destinations;
  const products = d.products ?? {};
  const counts: OutcomeCounts = {
    ...zero,
    created: n(products.skus_created) + n(d.inventory?.inventory_rows) + n(d.sales?.rows_inserted) + n(d.period_sales?.period_rows),
    updated: Math.max(0, n(products.rows_imported) - n(products.skus_created)) + n(d.sales?.rows_updated),
    unchanged: n(d.sales?.rows_unchanged),
    productsCreated: n(products.products_created),
  };
  const notes = r.rows_excluded ? [`${r.rows_excluded} summary or total rows were left out on purpose.`] : [];
  const destination = d.sales || d.period_sales ? IMPORT_DESTINATIONS.sales : d.inventory ? IMPORT_DESTINATIONS.inventory : IMPORT_DESTINATIONS.products;
  const warnings = Object.values(d).flatMap((stats) => (Array.isArray(stats?.warnings) ? (stats.warnings as string[]) : []));
  return summary(counts, { created: "New or saved records", updated: "Updated records", unchanged: "Already imported", productsCreated: "New products" },
    { notes, destination, warnings, ...(r.rows_excluded ? { excluded: r.rows_excluded } : {}) });
}

/** The server refused the whole import: nothing was written. */
export function summarizeFailure(message: string): ImportSummary {
  return summary({ ...zero }, {}, { errors: [message] });
}

export function combineSummaries(list: ImportSummary[]): ImportSummary {
  const counts = list.reduce<OutcomeCounts>((sum, s) => ({
    created: sum.created + s.counts.created, updated: sum.updated + s.counts.updated, unchanged: sum.unchanged + s.counts.unchanged,
    skipped: sum.skipped + s.counts.skipped, failed: sum.failed + s.counts.failed,
    productsCreated: n(sum.productsCreated) + n(s.counts.productsCreated),
  }), { ...zero, productsCreated: 0 });
  let outcome = importOutcome(counts);
  if (outcome !== "failed" && list.some((s) => s.outcome === "failed" || s.outcome === "partial")) outcome = "partial";
  return {
    outcome, counts, labels: list.length === 1 ? list[0].labels : { created: "New or saved records", updated: "Updated records", unchanged: "Already imported", productsCreated: "New products" },
    errors: list.flatMap((s) => s.errors), warnings: list.flatMap((s) => s.warnings), notes: list.flatMap((s) => s.notes),
    excluded: list.reduce((sum, s) => sum + n(s.excluded), 0),
    destination: list.find((s) => s.outcome !== "failed")?.destination,
  };
}

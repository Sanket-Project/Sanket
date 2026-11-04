import type { InventoryLevel, LocationCoverage, WarehouseRow } from "@/api/inventory";

const MAX_COLUMNS = 6;
const code = (raw: string) => raw.trim().toLowerCase();

export interface StockCell { units: number | null; label: string; tone: "low" | "excess" | "normal" | "muted" }

/** Rows arrive largest first, so the fold keeps the warehouses that matter most. */
export function pickColumns(rows: WarehouseRow[]) {
  if (rows.length <= MAX_COLUMNS) return { shown: rows, other: [] as WarehouseRow[] };
  return { shown: rows.slice(0, MAX_COLUMNS - 1), other: rows.slice(MAX_COLUMNS - 1) };
}

export function stockCell(levels: Pick<InventoryLevel, "location" | "available_units">[], coverage: LocationCoverage[], codes: string[]): StockCell {
  const here = levels.filter((level) => codes.includes(code(level.location)));
  if (!here.length) return { units: null, label: "Not stocked", tone: "muted" };
  const units = here.reduce((sum, level) => sum + level.available_units, 0);
  if (codes.length > 1) return { units, label: "", tone: "normal" };
  const cover = coverage.find((item) => code(item.location) === codes[0]);
  if (cover?.status === "excess") return { units, label: "Overstock", tone: "excess" };
  if (cover?.cover_days == null) return { units, label: "Cover unknown", tone: "muted" };
  const days = `${Math.round(cover.cover_days)} days`;
  return cover.status === "critical" || cover.status === "low"
    ? { units, label: `${days}, low`, tone: "low" } : { units, label: days, tone: "normal" };
}

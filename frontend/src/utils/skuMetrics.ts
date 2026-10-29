import type { Sku } from "@/types/api";

/** Gross margin %, or null when price or cost is missing or price is zero. */
export function marginPct(s: Sku): number | null {
  const price = s.unit_price != null ? Number(s.unit_price) : null;
  const cost = s.unit_cost != null ? Number(s.unit_cost) : null;
  if (price == null || cost == null || price === 0) return null;
  return ((price - cost) / price) * 100;
}

/** Mean margin over SKUs that have one; unpriced SKUs are excluded, not counted as 0%. */
export function averageMargin(skus: Sku[]): { value: number | null; priced: number } {
  const margins = skus.map(marginPct).filter((m): m is number => m != null);
  return { value: margins.length ? margins.reduce((a, b) => a + b, 0) / margins.length : null, priced: margins.length };
}

/** Comparator that keeps nulls last regardless of direction. */
export const nullsLast = (a: number | null, b: number | null, dir: 1 | -1) =>
  a == null && b == null ? 0 : a == null ? 1 : b == null ? -1 : (a - b) * dir;

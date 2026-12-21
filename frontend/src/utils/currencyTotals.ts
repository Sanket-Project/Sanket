export type ByCurrency = Record<string, Record<string, number>> | undefined;

/**
 * A total in its currency, or each currency's own total side by side — never a
 * cross-currency sum. A currency without this figure is left out, not shown as
 * zero; null means no currency has it.
 */
export function totalText(
  total: number | null | undefined,
  currency: string | null | undefined,
  byCurrency: ByCurrency,
  field: string,
  fmt: (n: number, currency: string | null) => string,
): string | null {
  if (total != null) return fmt(total, currency ?? null);
  const parts = Object.entries(byCurrency ?? {})
    .filter(([, t]) => typeof t[field] === "number")
    .map(([code, t]) => fmt(t[field], code));
  return parts.length ? parts.join(" · ") : null;
}

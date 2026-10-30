import type { ReactNode } from "react";
import type { SalesTimeseriesResponse } from "@/api/salesAnalytics";
import { KpiTrendCard } from "@/components/sales/KpiTrendCard";
import { useFormattedCurrency } from "@/hooks/useFormattedCurrency";
import { fmtNumber } from "@/utils/format";
import { percentChange } from "@/utils/salesComparison";

/**
 * Sales, items and sales records for the chosen range, each against the equal-length
 * range before it. Sparklines use finished days only: today is still filling up and
 * would read as a fall. `children` is the row's trailing card.
 */
export function SalesKpiRow({ series, loading, failed, children }: {
  series?: SalesTimeseriesResponse; loading: boolean; failed: boolean; children?: ReactNode;
}) {
  const { formatPrice } = useFormattedCurrency();
  const observed = (series?.series ?? []).filter(point => point.units_sold != null);
  const settled = (series?.series ?? []).filter(point => !series?.current_bucket || point.bucket < series.current_bucket);
  const ready = !failed && observed.length > 0;
  const mixed = (series?.currencies.length ?? 0) > 1;
  const prior = series?.previous_period ?? null;

  const units = observed.reduce((sum, point) => sum + (point.units_sold ?? 0), 0);
  const revenue = observed.reduce((sum, point) => sum + (point.gross_revenue ?? 0), 0);
  const recordsCounted = ready && observed.every(point => point.transactions != null);
  const records = observed.reduce((sum, point) => sum + (point.transactions ?? 0), 0);
  const money = mixed
    ? (series?.currencies ?? []).map(code => formatPrice(observed.reduce((sum, point) => sum + (point.revenue_by_currency?.[code] ?? 0), 0), code)).join(" · ")
    : formatPrice(revenue, series?.currency);

  const noComparison = (earlier: number | null | undefined, inMoney: boolean) =>
    !ready ? (loading ? "Loading…" : "Comparison unavailable")
      : inMoney && mixed ? "Mixed currencies can't be compared"
      : !prior ? "No earlier sales to compare"
      : earlier == null ? "Earlier sales used another currency"
      : "No sales in the previous period";
  const value = (shown: ReactNode) => loading ? "Loading…" : !ready ? "Unavailable" : shown;

  return (
    <section aria-label="Sales metrics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTrendCard label="Sales (before returns)" value={value(money)}
        points={mixed ? undefined : settled.map(point => point.units_sold == null ? null : point.gross_revenue)}
        change={mixed || !ready ? null : percentChange(revenue, prior?.gross_revenue ?? null)} changeLabel="vs previous period"
        unavailable={noComparison(prior?.gross_revenue, true)} />
      <KpiTrendCard label="Items sold" value={value(fmtNumber(units))} note="Before returns"
        points={settled.map(point => point.units_sold)}
        change={ready ? percentChange(units, prior?.units_sold ?? null) : null} changeLabel="vs previous period"
        unavailable={noComparison(prior?.units_sold, false)} />
      <KpiTrendCard label="Sales records" value={value(recordsCounted ? fmtNumber(records) : "Not counted yet")} note="Orders, not items"
        points={recordsCounted ? settled.map(point => point.transactions ?? null) : undefined}
        change={recordsCounted ? percentChange(records, prior?.transactions ?? null) : null} changeLabel="vs previous period"
        unavailable={ready && !recordsCounted ? "Sales records are not counted yet" : noComparison(prior?.transactions, false)} />
      {children}
    </section>
  );
}

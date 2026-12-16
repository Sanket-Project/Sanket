import { PageHeader } from "@/components/ui/PageHeader";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { DollarSign, TrendingUp, Package, AlertTriangle, Warehouse, CheckCircle2, Layers, CircleDollarSign } from "@/components/ui/icons";
import { Link } from "react-router";
import { financialApi } from "@/api/financial";
import { MetricTile } from "@/components/ui/MetricTile";
import { Select } from "@/components/ui/Select";
import { Section } from "@/components/ui/Section";
import { DataTable } from "@/components/ui/Table";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { fmtCompact } from "@/utils/format";
import { totalText, type ByCurrency } from "@/utils/currencyTotals";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { useFormattedCurrency } from "@/hooks/useFormattedCurrency";

export const FinancialImpactPage = () => {
  const industry = useWorkspaceIndustry();
  const [horizon, setHorizon] = useState(12);
  const { formatPrice } = useFormattedCurrency();
  const fmt = (n: number, currency: string | null) => formatPrice(n, currency, { compact: true });
  const total = (t: number | null | undefined, c: string | null | undefined, by: ByCurrency, field: string) => totalText(t, c, by, field, fmt);

  const impactQuery = useQuery({
    queryKey: ["financial-impact", industry, horizon],
    queryFn: () => financialApi.impact(horizon),
  });

  const costsQuery = useQuery({
    queryKey: ["cost-analysis", industry],
    queryFn: () => financialApi.costAnalysis(),
  });

  if (impactQuery.isLoading || costsQuery.isLoading) return <LoadingState variant="card" label="Loading financial impact" />;

  const impact = impactQuery.data;
  const costs = costsQuery.data;
  const nEstimate = (costs?.skus ?? []).filter((s) => s.on_hand_source === "fallback").length;
  // Sorting raw amounts only means something when every row shares one currency.
  const impactSingle = impact?.currency != null;
  const costsSingle = costs?.currency != null;

  return (
    <div className="space-y-3">
      <PageHeader
        eyebrow={<><DollarSign size={14} aria-hidden="true" /> Financial impact</>}
        title="Revenue at risk & inventory costs"
        description="Quantifies the financial exposure of current forecast uncertainty."
        actions={
          <div className="w-40">
            <Select label="Horizon" size="sm" value={String(horizon)} onChange={(e) => setHorizon(Number(e.target.value))}
              options={[4, 8, 12, 26].map((w) => ({ value: String(w), label: `${w} weeks` }))} />
          </div>
        }
      />

      {nEstimate > 0 && (
        <div className="flex flex-wrap items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3">
          <AlertTriangle size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-300" />
          <div className="min-w-0 flex-1 text-amber-900 dark:text-amber-100">
            <p className="text-sm font-medium">{nEstimate} SKU{nEstimate !== 1 ? "s" : ""} using estimated stock</p>
            <p className="mt-0.5 text-xs">
              Holding costs for those rows are calculated from <code className="rounded bg-surface-2 px-1 font-mono">safety_stock × 2</code> — an estimate, not real warehouse data. Cost figures may be inaccurate.
            </p>
          </div>
          <Link to="/workspace/inventory" className="btn-secondary focus-ring inline-flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-xs">
            <Warehouse size={12} aria-hidden="true" />Fix in Inventory
          </Link>
        </div>
      )}

      {impactQuery.isError ? (
        <div className="rounded-2xl surface-glass">
          <ErrorState title="Revenue at risk could not be loaded" message="This is not zero exposure." retryLabel="Retry exposure" onRetry={() => void impactQuery.refetch()} />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
          <MetricTile label="Revenue at risk" provenance="estimated" value={total(impact?.total_revenue_at_risk, impact?.currency, impact?.totals_by_currency, "revenue_at_risk")} hint="P90 − P50 demand gap × unit price" unavailableReason="No priced forecast in this horizon" icon={<TrendingUp size={16} aria-hidden="true" />} tone="warning" />
          <MetricTile label="Excess inventory cost" provenance="estimated" value={total(impact?.total_excess_cost, impact?.currency, impact?.totals_by_currency, "excess_inventory_cost")} unavailableReason="Needs unit cost and stock" icon={<Package size={16} aria-hidden="true" />} />
          <MetricTile label="Total financial impact" provenance="estimated" value={total(impact?.net_impact, impact?.currency, impact?.totals_by_currency, "total_impact")} unavailableReason="Needs the two figures above" icon={<AlertTriangle size={16} aria-hidden="true" />} tone="danger" />
        </div>
      )}

      {costsQuery.isError ? (
        <div className="rounded-2xl surface-glass">
          <ErrorState title="Inventory costs could not be loaded" retryLabel="Retry costs" onRetry={() => void costsQuery.refetch()} />
        </div>
      ) : costs && (
        <Section title="Holding vs. stockout exposure" description={`Annual cost estimate per SKU · first ${Math.min(20, costs.skus.length)} of ${costs.skus.length}`}>
          <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <MetricTile icon={<Layers size={16} aria-hidden="true" />} label="Annual holding cost" provenance="estimated" value={total(costs.totals.annual_holding_cost, costs.currency, costs.totals_by_currency, "holding_cost_annual")} unavailableReason="Needs unit cost and stock" />
            <MetricTile icon={<AlertTriangle size={16} aria-hidden="true" />} label="Stockout exposure" provenance="estimated" value={total(costs.totals.stockout_exposure_cost, costs.currency, costs.totals_by_currency, "stockout_exposure_cost")} unavailableReason="Needs unit price and forecast" />
            <MetricTile icon={<CircleDollarSign size={16} aria-hidden="true" />} label="Combined impact" provenance="estimated" value={total(costs.totals.total_impact, costs.currency, costs.totals_by_currency, "total_impact")} unavailableReason="Needs the two figures beside it" tone="danger" />
          </div>
          {costs.skus.length > 0 && (
            <DataTable data={costs.skus.slice(0, 20)} rowKey={(s) => s.sku_id} caption="Holding and stockout cost by SKU" density="compact" mobile="cards" columns={[
              { key: "sku", header: "SKU", rowHeader: true, priority: "primary", render: (s) => <span className="font-mono text-xs">{s.sku_code}</span> },
              { key: "onhand", header: "On hand", align: "right", sortValue: (s) => s.on_hand_units, render: (s) => fmtCompact(s.on_hand_units) },
              { key: "source", header: "Source", render: (s) => s.on_hand_source === "fallback"
                  ? <span className="inline-flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-200"><AlertTriangle size={10} aria-hidden="true" />Estimate</span>
                  : <span className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800 dark:text-emerald-200"><CheckCircle2 size={10} aria-hidden="true" />Recorded</span> },
              { key: "safety", header: "Safety stock", align: "right", priority: "secondary", render: (s) => fmtCompact(s.safety_stock) },
              { key: "holding", header: "Holding cost", align: "right", sortValue: costsSingle ? (s) => s.holding_cost_annual : undefined, render: (s) => fmt(s.holding_cost_annual, s.currency) },
              { key: "excess", header: "Excess holding", align: "right", sortValue: costsSingle ? (s) => s.excess_holding_cost : undefined, render: (s) => fmt(s.excess_holding_cost, s.currency) },
              { key: "stockout", header: "Stockout risk", align: "right", sortValue: costsSingle ? (s) => s.stockout_exposure_cost : undefined, render: (s) => fmt(s.stockout_exposure_cost, s.currency) },
              { key: "total", header: "Total", align: "right", sortValue: costsSingle ? (s) => s.total_impact : undefined, render: (s) => <span className="font-medium text-content">{fmt(s.total_impact, s.currency)}</span> },
            ]} />
          )}
        </Section>
      )}

      {impact && impact.by_sku.length > 0 && (
        <Section title="Revenue at risk by SKU" description="P90 − P50 demand gap × unit price">
          <DataTable data={impact.by_sku.slice(0, 20)} rowKey={(r) => r.sku_id} caption="Revenue at risk by SKU" density="compact" mobile="cards" columns={[
            { key: "sku", header: "SKU", rowHeader: true, priority: "primary", render: (r) => <span className="font-mono text-xs">{r.sku_code}</span> },
            { key: "p50", header: "P50 demand", align: "right", render: (r) => fmtCompact(r.p50_demand) },
            { key: "p90", header: "P90 demand", align: "right", render: (r) => fmtCompact(r.p90_demand) },
            { key: "price", header: "Unit price", align: "right", priority: "secondary", render: (r) => fmt(r.unit_price, r.currency) },
            { key: "risk", header: "Revenue at risk", align: "right", sortValue: impactSingle ? (r) => r.revenue_at_risk : undefined, render: (r) => fmt(r.revenue_at_risk, r.currency) },
            { key: "excess", header: "Excess cost", align: "right", sortValue: impactSingle ? (r) => r.excess_inventory_cost : undefined, render: (r) => fmt(r.excess_inventory_cost, r.currency) },
            { key: "net", header: "Net impact", align: "right", sortValue: impactSingle ? (r) => r.total_impact : undefined, render: (r) => <span className="font-medium text-content">{fmt(r.total_impact, r.currency)}</span> },
          ]} />
        </Section>
      )}
    </div>
  );
};

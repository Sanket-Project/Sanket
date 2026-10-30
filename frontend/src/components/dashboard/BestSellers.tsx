import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { salesAnalyticsApi, type TopProductPeriod, type TopProductRow } from "@/api/salesAnalytics";
import { ArrowRight } from "@/components/ui/icons";
import { Card } from "@/components/ui/Card";
import { Select } from "@/components/ui/Select";
import { Table, type Column } from "@/components/ui/Table";
import { ErrorState, LoadingState, UnavailableState } from "@/components/ui/StateViews";
import { useFormattedCurrency } from "@/hooks/useFormattedCurrency";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { fmtNumber } from "@/utils/format";

const PERIODS = [{ value: "today", label: "Today" }, { value: "week", label: "This week" }, { value: "month", label: "This month" }, { value: "year", label: "This year" }, { value: "all", label: "All time" }];

/** Recorded sales ranked by the sales-analytics API; no ratings or thumbnails exist to show. */
export function BestSellers() {
  const industry = useWorkspaceIndustry();
  const { formatPrice } = useFormattedCurrency();
  const [period, setPeriod] = useState<TopProductPeriod>("month");
  const top = useQuery({ queryKey: ["dashboard-top-products", industry, period], queryFn: () => salesAnalyticsApi.topProducts(period, 5), retry: false });
  const columns: Column<TopProductRow & { rank: number }>[] = [
    { key: "rank", header: "#", width: "3rem", render: p => <span className="grid h-6 w-6 place-items-center rounded-full bg-surface-3 text-xs font-semibold text-content-muted">{p.rank}</span> },
    { key: "name", header: "Product", priority: "primary", sortValue: p => p.product_name, render: p => <><p className="break-words font-medium text-content">{p.product_name}</p><p className="mt-0.5 break-all font-mono text-xs text-content-muted">{p.sku_code}</p></> },
    { key: "units", header: "Items sold", align: "right", priority: "secondary", sortValue: p => p.units_sold, render: p => fmtNumber(p.units_sold) },
    { key: "sales", header: "Sales amount", align: "right", sortValue: p => p.gross_revenue, render: p => <>{formatPrice(p.gross_revenue, p.currency)}{p.returns > 0 && <span className="block text-xs text-content-muted">{fmtNumber(p.returns)} returned</span>}</> },
  ];
  return (
    <Card title="Best selling products" description="Ranked by items sold, before returns"
      action={<div className="flex items-center gap-3">
        <Select size="sm" aria-label="Best-seller period" value={period} onChange={event => setPeriod(event.target.value as TopProductPeriod)} options={PERIODS} />
        <Link to="/workspace/sales-analytics" className="hidden items-center gap-1 text-xs font-semibold text-[var(--accent)] sm:inline-flex">View all <ArrowRight size={13} /></Link>
      </div>}>
      {top.isLoading ? <LoadingState variant="table" rows={5} label="Loading products" />
        : top.isError ? <ErrorState title="Product sales unavailable" retryLabel="Retry products" onRetry={() => void top.refetch()} />
        : !top.data?.products.length ? <UnavailableState title="No sales recorded for this period" reason="Try another period, or connect a sales source and import your history." />
        : <Table data={top.data.products.map((p, i) => ({ ...p, rank: i + 1 }))} rowKey={p => p.sku_id} columns={columns} caption="Best-selling products" density="compact" mobile="cards" maxHeight={420} />}
    </Card>
  );
}

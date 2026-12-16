import { Star } from "@/components/ui/icons";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { salesAnalyticsApi, type TopProductPeriod, type TopProductRow } from "@/api/salesAnalytics";
import clsx from "clsx";
import { CardLink } from "@/components/dashboard/CardLink";
import { Card } from "@/components/ui/Card";
import { Select } from "@/components/ui/Select";
import { Table, type Column } from "@/components/ui/Table";
import { ErrorState, LoadingState, UnavailableState } from "@/components/ui/StateViews";
import { useFormattedCurrency } from "@/hooks/useFormattedCurrency";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { fmtNumber } from "@/utils/format";

const PERIODS = [{ value: "today", label: "Today" }, { value: "week", label: "This week" }, { value: "month", label: "This month" }, { value: "year", label: "This year" }, { value: "all", label: "All time" }];

/** Recorded sales ranked by the sales-analytics API; no ratings or thumbnails exist to show. */
export function BestSellers({ className, headingLevel = 2 }: { className?: string; headingLevel?: 2 | 3 }) {
  const industry = useWorkspaceIndustry();
  const { formatPrice } = useFormattedCurrency();
  const [period, setPeriod] = useState<TopProductPeriod>("month");
  const top = useQuery({ queryKey: ["dashboard-top-products", industry, period], queryFn: () => salesAnalyticsApi.topProducts(period, 5), retry: false });
  // Two columns, rank beside the name: the card sits in the narrow third of the grid, where four columns wrapped every name.
  const columns: Column<TopProductRow & { rank: number }>[] = [
    { key: "name", header: "Product", priority: "primary", sortValue: p => p.product_name, render: p => <div className="flex min-w-0 items-start gap-2.5">
      <span className="mt-px grid h-5 w-5 shrink-0 place-items-center rounded-full bg-surface-3 text-xs font-semibold text-content-muted">{p.rank}</span>
      <div className="min-w-0"><p className="break-words font-medium text-content">{p.product_name}</p><p className="mt-0.5 break-all font-mono text-xs text-content-muted">{p.sku_code}</p></div>
    </div> },
    { key: "sold", header: "Sold", align: "right", priority: "secondary", sortValue: p => p.units_sold, render: p => <>
      <p className="whitespace-nowrap font-medium text-content">{fmtNumber(p.units_sold)} items</p>
      <p className="whitespace-nowrap text-xs text-content-muted">{formatPrice(p.gross_revenue, p.currency)}</p>
      {p.returns > 0 && <p className="whitespace-nowrap text-xs text-content-muted">{fmtNumber(p.returns)} returned</p>}
    </> },
  ];
  return (
    <Card icon={<Star size={17} aria-hidden="true" />} hue="plum" as="section" headingLevel={headingLevel} title="Best selling products" description="Ranked by items sold, before returns" className={clsx("flex flex-col", className)}
      action={<Select size="sm" aria-label="Best-seller period" value={period} onChange={event => setPeriod(event.target.value as TopProductPeriod)} options={PERIODS} />}>
      {top.isLoading ? <LoadingState variant="table" rows={5} label="Loading products" />
        : top.isError ? <ErrorState title="Product sales unavailable" retryLabel="Retry products" onRetry={() => void top.refetch()} />
        : !top.data?.products.length ? <UnavailableState title="No sales recorded for this period" reason="Try another period, or connect a sales source and import your history." />
        : <Table data={top.data.products.map((p, i) => ({ ...p, rank: i + 1 }))} rowKey={p => p.sku_id} columns={columns} caption="Best-selling products" density="compact" mobile="cards" maxHeight={420} />}
      <CardLink to="/workspace/sales-analytics">Open sales analytics</CardLink>
    </Card>
  );
}

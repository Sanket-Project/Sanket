import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { salesAnalyticsApi, type BranchRow, type BranchSkuRow, type LocationNoun } from "@/api/salesAnalytics";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ChevronDown, ChevronRight } from "@/components/ui/icons";
import { QueryBoundary, LoadingState } from "@/components/ui/StateViews";
import { Table, type Column } from "@/components/ui/Table";
import { useFormattedCurrency } from "@/hooks/useFormattedCurrency";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { useAuthStore } from "@/stores/auth";
import { fmtNumber } from "@/utils/format";

const PAGE = 25;
const GROUP_LABEL = { good: "Good", mid: "Mid", low: "Low", new: "Too new" } as const;
const change = (pct: number | null) => (pct == null ? "Not enough history" : pct < 0 ? `−${-pct}%` : `+${pct}%`);

function WarehouseSkus({ row, lookbackDays }: { row: BranchRow; lookbackDays: number }) {
  const tenant = useAuthStore((state) => state.tenantId);
  const industry = useWorkspaceIndustry();
  const { formatPrice } = useFormattedCurrency();
  const [offset, setOffset] = useState(0);
  const query = useQuery({
    queryKey: ["sales-branch-skus", industry, tenant, row.code, lookbackDays, offset],
    queryFn: () => salesAnalyticsApi.branchSkus(row.code, lookbackDays, offset, PAGE),
    retry: false, placeholderData: keepPreviousData,
  });
  const columns: Column<BranchSkuRow>[] = [
    { key: "sku", header: "Product / SKU", rowHeader: true, render: (sku) => <><span className="block font-medium text-content">{sku.variant ? `${sku.product_name}, ${sku.variant}` : sku.product_name}</span><span className="font-mono text-xs text-content-muted">{sku.sku_code}</span></> },
    { key: "units", header: "Items sold", align: "right", render: (sku) => fmtNumber(sku.units_sold) },
    { key: "earned", header: "Earned", align: "right", render: (sku) => <>{sku.gross_revenue == null ? "Amount unavailable" : formatPrice(sku.gross_revenue, sku.currency)}{sku.returns > 0 && <span className="block text-xs text-content-muted">{fmtNumber(sku.returns)} returned</span>}</> },
    { key: "group", header: "Group", align: "right", render: (sku) => (sku.group ? GROUP_LABEL[sku.group] : "Not ranked") },
  ];
  return <div className="bg-surface-2 p-3">
    <QueryBoundary query={query} loading={<LoadingState variant="table" rows={3} label={`Loading SKUs sold at ${row.name}`} />} errorTitle="These SKUs could not be loaded" retryLabel="Retry SKUs">
      {(data) => <>
        <Table data={data.skus} rowKey={(sku) => sku.sku_id} columns={columns} caption={`SKUs sold at ${row.name}`} density="compact" empty="No SKU sales in this period." />
        {data.total > PAGE && <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-content-muted">
          <span>{fmtNumber(data.offset + 1)}–{fmtNumber(Math.min(data.offset + PAGE, data.total))} of {fmtNumber(data.total)} SKUs</span>
          <span className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous page</Button>
            <Button size="sm" variant="secondary" disabled={offset + PAGE >= data.total} onClick={() => setOffset(offset + PAGE)}>Next page</Button>
          </span>
        </div>}
      </>}
    </QueryBoundary>
  </div>;
}

export function WarehouseSalesTable({ rows, lookbackDays, period, unassigned, noun }: { rows: BranchRow[]; lookbackDays: number; period: string; unassigned: number; noun: LocationNoun }) {
  const { formatPrice } = useFormattedCurrency();
  const [open, setOpen] = useState<string | null>(null);
  const title = noun.charAt(0).toUpperCase() + noun.slice(1);
  const money = (row: BranchRow) => row.gross_revenue != null ? formatPrice(row.gross_revenue, row.currency)
    : Object.entries(row.revenue_by_currency).map(([code, amount]) => formatPrice(amount, code)).join(" · ") || "Amount unavailable";
  const columns: Column<BranchRow>[] = [
    { key: "name", header: title, rowHeader: true, render: (row) => {
      const shown = open === row.code;
      return <button type="button" aria-expanded={shown} aria-label={`${shown ? "Hide" : "Show"} SKUs sold at ${row.name}`} onClick={() => setOpen(shown ? null : row.code)} className="focus-ring flex items-center gap-2 rounded text-left">
        {shown ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}{row.name}
      </button>;
    } },
    { key: "units", header: "Items sold", align: "right", render: (row) => fmtNumber(row.units_sold) },
    { key: "earned", header: "Earned", align: "right", render: money },
    { key: "share", header: "Share of items", align: "right", render: (row) => (row.share == null ? "—" : `${row.share}%`) },
    { key: "change", header: `Items vs previous ${lookbackDays} days`, align: "right", render: (row) => change(row.change_pct) },
  ];
  return <section aria-label={`${title} sales detail`}>
    <Card title={`Sales by ${noun}`} description={`What each ${noun} sold and earned · ${period}`}>
      <Table data={rows} rowKey={(row) => row.code} columns={columns} caption={`Sales by ${noun}`} density="compact"
        expandedRow={(row) => (open === row.code ? <WarehouseSkus row={row} lookbackDays={lookbackDays} /> : null)} />
      {unassigned > 0 && <p className="mt-3 text-sm text-content-muted">{fmtNumber(unassigned)} sales records have no {noun} name, so they aren't in this comparison.</p>}
    </Card>
  </section>;
}

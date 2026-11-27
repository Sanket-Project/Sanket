import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { ChartTypeSelect } from "./ChartTypeSelect";
import { useChartType, CATEGORY_TYPES } from "./useChartType";
import { ChartStats, type ChartStat } from "./kit";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { useFormattedCurrency } from "@/hooks/useFormattedCurrency";
import { fmtNumber } from "@/utils/format";

export interface BranchSalesRow {
  name: string;
  amount: number | null;
  units: number;
  currency: string | null;
  revenue_by_currency?: Record<string, number>;
}

/** Rows shown before "View all" in the compact variant. */
const COMPACT_ROWS = 4;
const BAR_ONLY = ["bar"] as const;
const COLORS = Array.from({ length: 6 }, (_, index) => `var(--chart-category-${index + 1})`);

/** Direct labels keep the comparison readable without hover or color decoding. */
export function BranchSales({ rows, period, net = false, unassigned = 0, grouping = "branch", variant = "card" }: {
  rows: BranchSalesRow[];
  period: string;
  net?: boolean;
  unassigned?: number;
  grouping?: "branch" | "location";
  /** "compact" is the Sales Analytics card: top rows, a measure switch, and the rest behind "View all". */
  variant?: "card" | "compact";
}) {
  const { formatPrice } = useFormattedCurrency();
  const [measure, setMeasure] = useState<"amount" | "units">("amount");
  const [showAll, setShowAll] = useState(false);
  const [showOther, setShowOther] = useState(false);
  const named = rows.filter(row => row.name.trim());
  const currencies = new Set(named.flatMap(row => row.revenue_by_currency
    ? Object.keys(row.revenue_by_currency) : row.currency ? [row.currency] : []));
  const byMoney = currencies.size === 1 && !currencies.has("unknown") && named.every(row => row.amount != null);
  const byAmount = byMoney && (variant === "card" || measure === "amount");
  const value = (row: BranchSalesRow) => byAmount ? row.amount! : row.units;
  const sorted = [...named].sort((a, b) => value(b) - value(a) || a.name.localeCompare(b.name));
  const max = Math.max(...sorted.map(row => Math.abs(value(row))), 1);
  const total = sorted.reduce((sum, row) => sum + value(row), 0);
  const hasNegative = sorted.some(row => value(row) < 0);
  const money = (row: BranchSalesRow) => row.amount == null
    ? Object.entries(row.revenue_by_currency ?? {}).map(([code, amount]) => formatPrice(amount, code)).join(" · ") || "Sales amount unavailable"
    : formatPrice(row.amount, row.currency);
  const plural = grouping === "branch" ? "branches" : "locations";
  const canShare = !hasNegative && total > 0;
  const [chartType, setChartType] = useChartType(`${grouping}-sales`, canShare ? CATEGORY_TYPES : BAR_ONLY, "bar");
  if (!named.length) return null;
  const chartControl = <ChartTypeSelect label={grouping === "branch" ? "Branch chart type" : "Location chart type"} value={chartType} onChange={setChartType} types={canShare ? CATEGORY_TYPES : BAR_ONLY} />;
  // Keep small slices legible. The exact list below still includes every named row.
  const shareData = sorted.slice(0, sorted.length > 6 ? 5 : 6).map(row => ({ name: row.name, value: value(row) }));
  if (sorted.length > 6) shareData.push({ name: `Other ${plural}`, value: sorted.slice(5).reduce((sum, row) => sum + value(row), 0) });
  const takeaway = canShare ? `${sorted[0].name} accounts for ${Math.round(value(sorted[0]) / total * 100)}% of ${byAmount ? "sales amount" : "items sold"}.` : `Compare recorded ${byAmount ? "sales amounts" : "items sold"} at each ${grouping}.`;
  const shareNote = !canShare && <p className="mb-4 text-xs text-content-muted">Shares need non-negative values and a positive total. Bar view keeps these values visible.</p>;
  const measureName = net ? (byAmount ? "sales after returns" : "items after returns") : byAmount ? "sales amount" : "items sold";
  const shown = (amount: number) => byAmount ? formatPrice(amount, sorted[0].currency) : `${fmtNumber(amount)} items`;
  const share = (amount: number) => `${Math.round(amount / total * 100)}%`;
  const stats: ChartStat[] = [
    ...(value(sorted[0]) > 0 ? [{ label: `Top ${grouping}`, value: sorted[0].name, note: canShare ? `${share(value(sorted[0]))} of ${measureName}` : undefined }] : []),
    { label: `Total ${measureName}`, value: shown(total) },
    { label: grouping === "branch" ? "Branches" : "Locations", value: fmtNumber(sorted.length) },
  ];
  const statsRow = <div className="mb-5"><ChartStats items={stats} /></div>;
  const otherRows = sorted.length > 6 ? sorted.slice(5) : [];
  const isShare = chartType !== "bar";
  const shareChart = isShare && <>
    <div className="mb-4 flex flex-wrap items-center gap-5">
      <div className="relative w-full max-w-[260px] shrink-0" role="img" aria-label={`${chartType} chart: share of ${measureName} by ${grouping}, total ${shown(total)}. Exact values are listed beside it.`}>
        <ResponsiveContainer width="100%" height={240}>
          <PieChart>
            <Pie data={shareData} dataKey="value" nameKey="name" innerRadius={chartType === "donut" ? 62 : 0} outerRadius={92} paddingAngle={1} isAnimationActive={false}>
              {shareData.map((row, index) => <Cell key={row.name} fill={COLORS[index]} stroke="var(--surface)" />)}
            </Pie>
            <Tooltip formatter={(amount: number, name: string) => [shown(amount), name]}
              contentStyle={{ background: "var(--surface)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 12 }} itemStyle={{ color: "var(--text)" }} />
          </PieChart>
        </ResponsiveContainer>
        {chartType === "donut" && <div className="pointer-events-none absolute inset-0 grid place-content-center px-16 text-center">
          <p className="break-words text-base font-semibold tabular-nums text-content">{shown(total)}</p>
          <p className="text-xs text-content-muted">Total {measureName}</p>
        </div>}
      </div>
      <ul aria-label="Chart labels" className="min-w-0 flex-1 basis-40 space-y-3 text-sm">
        {shareData.map((row, index) => {
          const isOther = otherRows.length > 0 && index === shareData.length - 1;
          return <li key={row.name} className="flex items-start gap-2 text-content">
            <span aria-hidden="true" className="mt-1 h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: COLORS[index] }} />
            <div className="min-w-0">
              <p className="break-words font-medium">{row.name} · {share(row.value)}</p>
              <p className="mt-0.5 text-xs text-content-muted">{shown(row.value)}</p>
              {isOther && <button type="button" aria-expanded={showOther} onClick={() => setShowOther(open => !open)} className="focus-ring mt-1 rounded text-xs font-medium text-accent">{showOther ? "Show less" : `Show ${otherRows.length} more`}</button>}
              {isOther && showOther && <ul className="mt-2 space-y-1 text-xs text-content-muted">
                {otherRows.map(other => <li key={other.name} className="break-words">{other.name} · {share(value(other))} · {shown(value(other))}</li>)}
              </ul>}
            </div>
          </li>;
        })}
      </ul>
    </div>
    <p className="mb-4 text-xs text-content-muted">Share of all named {plural} · {measureName}.</p>
  </>;

  if (variant === "compact") {
    const list = (items: BranchSalesRow[]) => <ol className="space-y-5">
      {items.map(row => {
        const rank = sorted.indexOf(row) + 1;
        return <li key={row.name} className="grid grid-cols-[2rem_minmax(0,1fr)] items-start gap-3">
          <span aria-hidden="true" className="grid h-8 w-8 place-items-center rounded-lg bg-accent-soft text-sm font-semibold text-accent">{rank}</span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <p className="break-words font-medium text-content">{row.name}</p>
              <p className="font-mono text-sm font-semibold text-content">{byAmount || !byMoney ? money(row) : `${fmtNumber(row.units)} items`}</p>
            </div>
            <div aria-hidden="true" className="my-2 h-2 overflow-hidden rounded-full bg-surface-3">
              <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.abs(value(row)) / max * 100}%`, opacity: value(row) < 0 ? 0.45 : 1 }} />
            </div>
            <div className="flex flex-wrap justify-between gap-2 text-xs text-content-muted">
              <span>{fmtNumber(row.units)} items sold</span>
              {!hasNegative && total > 0 && <span>{Math.round(value(row) / total * 100)}%</span>}
            </div>
          </div>
        </li>;
      })}
    </ol>;
    const note = unassigned > 0 && <p className="mt-5 border-t border-line pt-4 text-sm text-content-muted">{fmtNumber(unassigned)} records have no {grouping} name and are excluded from this comparison.</p>;
    return <section aria-label={`Sales by ${grouping}`} className="min-w-0">
      <Card className="h-full" title={`Sales by ${grouping}`} description={`Where your sales are coming from · ${period}`}
        action={<div className="flex flex-wrap items-center justify-end gap-2">
          {chartControl}
          {byMoney && <Select size="sm" aria-label={`Measure sales by ${grouping}`} value={measure} onChange={event => setMeasure(event.target.value as typeof measure)}
            options={[{ value: "amount", label: "Sales amount" }, { value: "units", label: "Items sold" }]} />}
          {sorted.length > COMPACT_ROWS && <Button variant="secondary" size="sm" onClick={() => setShowAll(true)}>View all</Button>}
        </div>}>
        <p className="mb-4 text-sm font-semibold leading-relaxed text-content">{takeaway}</p>
        {statsRow}
        {shareChart}{shareNote}
        {!isShare && list(sorted.slice(0, COMPACT_ROWS))}
        {note}
      </Card>
      <Modal open={showAll} onClose={() => setShowAll(false)} title={`All ${plural}`} size="lg">
        <div className="max-h-[60dvh] overflow-y-auto pr-1">{list(sorted)}</div>
        {note}
      </Modal>
    </section>;
  }

  return <section aria-label={`Sales by ${grouping}`}>
    <Card title={`Sales by ${grouping}`} description={period} action={chartControl}>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3 border-b border-line pb-5">
        <div>
          <p className="text-base font-semibold leading-relaxed text-content">{takeaway}</p>
          <p className="mt-1 text-sm text-content-muted">{net ? "Sales after returns." : "Sales before returns."} {chartType !== "bar" ? `Larger slices mean a larger share of ${byAmount ? "sales amount" : "items sold"}.` : byMoney ? "Longer bars mean larger amounts." : "Bars compare item counts because amounts use different currencies."}</p>
          {hasNegative && <p className="mt-2 text-sm text-content-muted">Negative values are shown with a minus sign; bar length shows their size.</p>}
        </div>
        <span className="rounded-full bg-surface-2 px-3 py-1 text-xs font-medium text-content-muted">{named.length} {named.length === 1 ? grouping : plural}</span>
      </div>
      {statsRow}
      {shareChart}{shareNote}
      {!isShare && <ol className="max-h-[560px] space-y-6 overflow-y-auto pr-1">
        {sorted.map((row, index) => <li key={row.name} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-3">
          <span aria-hidden="true" className="pt-0.5 font-mono text-xs text-content-subtle">{String(index + 1).padStart(2, "0")}</span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <p className="break-words font-medium text-content">{row.name}</p>
              <p className="font-mono text-sm font-semibold text-content">{byAmount || !byMoney ? money(row) : `${fmtNumber(row.units)} items`}</p>
            </div>
            <div aria-hidden="true" className="my-2 h-2 overflow-hidden rounded-full bg-surface-3">
              <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.abs(value(row)) / max * 100}%`, opacity: value(row) < 0 ? 0.45 : 1 }} />
            </div>
            <div className="flex flex-wrap justify-between gap-2 text-xs text-content-muted">
              <span>{fmtNumber(row.units)} {net ? "items after returns" : "items sold"}{net && (row.amount ?? 0) < 0 ? " · Returns exceeded sales" : ""}</span>
              {!hasNegative && total > 0 && <span>{Math.round(value(row) / total * 100)}% of {grouping} {byAmount ? "sales amount" : "items sold"}</span>}
            </div>
          </div>
        </li>)}
      </ol>}
      {unassigned > 0 && <p className="mt-5 border-t border-line pt-4 text-sm text-content-muted">{fmtNumber(unassigned)} records have no {grouping} name and are excluded from this comparison.</p>}
    </Card>
  </section>;
}

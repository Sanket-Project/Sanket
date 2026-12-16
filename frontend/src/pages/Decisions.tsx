import { PageHeader } from "@/components/ui/PageHeader";
import { useMemo, useState } from "react";
import { AISummary } from "@/components/ai/AISummary";
import { SupplierDraft } from "@/components/ai/SupplierDraft";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import toast from "react-hot-toast";
import { AlertTriangle, Check, ChevronDown, ChevronRight, LineChart, Package, RefreshCw, ShieldCheck, Target, X, CircleDollarSign, TrendingUp } from "@/components/ui/icons";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { MetricTile } from "@/components/ui/MetricTile";
import { FilterBar } from "@/components/ui/FilterBar";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Select } from "@/components/ui/Select";
import { Section } from "@/components/ui/Section";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { useFormattedCurrency } from "@/hooks/useFormattedCurrency";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { getErrorMessage } from "@/utils/errors";
import {
  decisionsApi,
  type Decision,
  type DecisionUrgency,
  type ConfidenceBand,
  type SkippedSku,
  type DecisionInputs,
} from "@/api/decisions";
import { groupByRoute } from "@/pages/decisionsRoutes";
import { invalidatePlanningData } from "@/api/planningKeys";

const URGENCY_STYLE: Record<DecisionUrgency, { label: string; variant: "danger" | "warning" | "info" | "default" }> = {
  critical: { label: "Order now", variant: "danger" },
  high: { label: "This week", variant: "warning" },
  normal: { label: "This cycle", variant: "info" },
  low: { label: "No rush", variant: "default" },
};

const CONFIDENCE_STYLE: Record<ConfidenceBand, { variant: "success" | "info" | "warning" | "danger" }> = {
  high: { variant: "success" },
  moderate: { variant: "info" },
  low: { variant: "warning" },
  insufficient: { variant: "danger" },
};

/**
 * The decision queue.
 *
 * A forecast is a number; this page is the sentence built from it — what to
 * order, why, and what it is worth. Every row can be expanded to the full
 * derivation, because a planner will not commit capital to a number they cannot
 * interrogate.
 */
export const DecisionsPage = () => {
  const industry = useWorkspaceIndustry();
  const queryClient = useQueryClient();
  const { formatPrice } = useFormattedCurrency();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"open" | "accepted" | "dismissed">("open");
  const [sortBy, setSortBy] = useState<"urgency" | "cover" | "value">("urgency");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [skipped, setSkipped] = useState<SkippedSku[]>([]);
  const [notes, setNotes] = useState<string[]>([]);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["decisions", industry, statusFilter],
    queryFn: () => decisionsApi.list({ status: statusFilter, limit: 200 }),
  });

  // Accepting or recomputing changes the queue, ROI and every screen that
  // shows open decisions (sidebar badges, dashboard, inventory next actions).
  const invalidate = () => {
    void invalidatePlanningData(queryClient);
  };

  const refresh = useMutation({
    mutationFn: decisionsApi.refresh,
    onSuccess: (res) => {
      invalidate();
      setSkipped(res.skipped ?? []);
      setNotes(res.notes ?? []);
      if (res.reason) toast(res.reason, { duration: 6000 });
      else toast.success(`${res.generated} recommendation(s) from ${res.skus_evaluated} SKUs`);
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  // Refresh whether or not the server accepted: a 409 (e.g. expired) means the
  // queue on screen is out of date.
  const accept = useMutation({
    mutationFn: ({ id, units }: { id: string; units?: number }) => decisionsApi.accept(id, { units }),
    onSuccess: () => toast.success("Recorded — this now counts towards your ROI ledger"),
    onError: (e) => toast.error(getErrorMessage(e)),
    onSettled: invalidate,
  });

  const dismiss = useMutation({
    mutationFn: (id: string) => decisionsApi.dismiss(id),
    onSuccess: () => toast.success("Dismissed"),
    onError: (e) => toast.error(getErrorMessage(e)),
    onSettled: invalidate,
  });

  // Each accept is independent: one expired row must not hide that the
  // others were recorded.
  const bulkAccept = useMutation({
    mutationFn: (items: Decision[]) =>
      Promise.allSettled(items.map((decision) => decisionsApi.accept(decision.id, {
        units: decision.kind === "purchase_order" ? decision.recommended_units : undefined,
      }))),
    onSuccess: (outcomes) => {
      setSelected(new Set());
      const failed = outcomes.filter((o): o is PromiseRejectedResult => o.status === "rejected");
      const recorded = outcomes.length - failed.length;
      if (failed.length) {
        toast.error(
          `${recorded} recorded, ${failed.length} could not be accepted: ${getErrorMessage(failed[0].reason)}`,
        );
      } else {
        toast.success(`${recorded} decisions recorded in your ROI ledger`);
      }
    },
    onError: (e) => toast.error(getErrorMessage(e)),
    onSettled: invalidate,
  });

  const decisions = useMemo(() => data?.decisions ?? [], [data?.decisions]);
  const visibleDecisions = useMemo(() => {
    const urgencyRank: Record<DecisionUrgency, number> = { critical: 0, high: 1, normal: 2, low: 3 };
    return [...decisions].sort((a, b) => {
      if (sortBy === "cover") return (a.inputs.days_of_cover ?? Number.POSITIVE_INFINITY) - (b.inputs.days_of_cover ?? Number.POSITIVE_INFINITY);
      // Unknown value sorts last rather than as zero.
      if (sortBy === "value") return (b.economics.revenue_protected ?? -1) - (a.economics.revenue_protected ?? -1);
      return urgencyRank[a.urgency] - urgencyRank[b.urgency];
    });
  }, [decisions, sortBy]);
  const totals = data?.totals;
  const currency = totals?.currency ?? "INR";
  // Missing money is null, so the tile says unavailable rather than showing a number.
  const money = (n: number | null | undefined) => (n == null ? null : formatPrice(n, currency, { compact: true }));
  const missingCost = decisions.filter((d) => d.kind === "purchase_order" && d.unit_cost == null).length;
  const missingPrice = decisions.filter((d) => d.kind === "purchase_order" && d.unit_price == null).length;
  const valuationNote = [
    missingCost ? `${missingCost} of ${totals?.purchase_orders ?? decisions.length} orders missing unit cost` : null,
    missingPrice ? `${missingPrice} missing unit price` : null,
  ].filter(Boolean).join(" · ");

  if (isLoading) return <LoadingState variant="card" label="Loading decisions" />;

  return (
    <div className="space-y-3">
      <PageHeader
        eyebrow={<><Target size={14} aria-hidden="true" /> Decision engine</>}
        title="What to order, and why"
        description="Forecasts turned into purchase decisions, sized against your lead times, service level and stock on hand."
        actions={<Button onClick={() => refresh.mutate()} loading={refresh.isPending} icon={<RefreshCw size={15} aria-hidden="true" />}>Recompute from latest forecast</Button>}
      />

      {isError && (
        <div className="rounded-2xl surface-glass">
          <ErrorState title="Decisions could not be loaded" message="This is not an empty queue." retryLabel="Retry decisions" onRetry={() => void refetch()} />
        </div>
      )}

      {skipped.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-100">
          <p className="font-medium">{skipped.length} SKU{skipped.length === 1 ? " was" : "s were"} left out of the last recompute</p>
          <ul className="mt-1 space-y-0.5 text-xs">
            {skipped.slice(0, 8).map((item) => (
              <li key={item.sku_code}><span className="font-mono font-semibold">{item.sku_code}</span> — {item.reason}</li>
            ))}
          </ul>
          {skipped.length > 8 && <p className="mt-1 text-xs">…and {skipped.length - 8} more.</p>}
          <Link to="/workspace/inventory" className="focus-ring mt-1 inline-block rounded text-xs font-medium underline">Update stock in Inventory</Link>
        </div>
      )}
      {notes.length > 0 && (
        <Section title="Network setup needed" divider={false}>
          <ul className="t-body list-disc pl-5">{notes.map((note) => <li key={note}>{note}</li>)}</ul>
          <Link to="/workspace/settings?tab=network" className="focus-ring mt-2 inline-block rounded text-sm font-medium text-accent underline">Set up network in Settings</Link>
        </Section>
      )}

      {totals && totals.purchase_orders > 0 && (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <MetricTile label="Orders to place" provenance="forecast" value={totals.purchase_orders} hint={`${totals.units_to_order.toLocaleString()} units`} icon={<Package size={16} aria-hidden="true" />} tone={totals.critical > 0 ? "danger" : "default"} />
          <MetricTile icon={<CircleDollarSign size={16} aria-hidden="true" />} label="Capital committed" provenance="forecast" value={money(totals.capital_committed)} hint="If you accept every order" unavailableReason={`Needs unit cost — ${valuationNote}`} />
          <MetricTile icon={<TrendingUp size={16} aria-hidden="true" />} label="Working capital vs. old policy" provenance="estimated" value={money(totals.working_capital_released_vs_baseline)} hint="Modeled difference versus buying P90 demand every week" unavailableReason="Needs unit cost for every order" tone="success" />
          <MetricTile icon={<ShieldCheck size={16} aria-hidden="true" />} label="Revenue at risk covered" provenance="estimated" value={money(totals.revenue_protected)} hint="Demand your stock cannot cover today" unavailableReason="Needs unit price for every order" tone={totals.revenue_protected != null && totals.revenue_protected > 0 ? "warning" : "default"} />
        </div>
      )}

      <FilterBar main
        label="Decision filters"
        filters={<>
          <SegmentedControl label="Decision status" value={statusFilter} onChange={setStatusFilter}
            options={[{ value: "open", label: "Open" }, { value: "accepted", label: "Accepted" }, { value: "dismissed", label: "Dismissed" }]} />
          <div className="w-48">
            <Select label="Sort" aria-label="Sort decisions" size="sm" value={sortBy} onChange={(event) => setSortBy(event.target.value as typeof sortBy)}
              options={[{ value: "urgency", label: "Urgency" }, { value: "cover", label: "Cover left" }, { value: "value", label: "Revenue protected" }]} />
          </div>
        </>}
        actions={statusFilter === "open" && selected.size > 0 ? (
          <Button size="sm" icon={<Check size={14} aria-hidden="true" />} loading={bulkAccept.isPending}
            onClick={() => bulkAccept.mutate(visibleDecisions.filter((decision) => selected.has(decision.id)))}>
            Accept selected ({selected.size})
          </Button>
        ) : undefined}
      />

      {isError ? null : decisions.length === 0 ? (
        <Card padding="none">
          <EmptyState art="target"
            icon={<Target size={22} />}
            title={
              statusFilter === "open"
                ? "No open recommendations"
                : `Nothing ${statusFilter} yet`
            }
            description={
              statusFilter === "open" ? (
                <>
                  Recommendations are derived from your latest completed forecast run — they are
                  never estimated. Run a forecast, then recompute here.
                </>
              ) : (
                "Decisions you act on will appear here, and feed the ROI dashboard."
              )
            }
            action={
              statusFilter === "open" ? (
                <div className="flex gap-2">
                  <Link to="/workspace/forecasts">
                    <Button variant="secondary" icon={<LineChart size={15} />}>
                      Go to forecasts
                    </Button>
                  </Link>
                  <Button onClick={() => refresh.mutate()} loading={refresh.isPending}>
                    Recompute
                  </Button>
                </div>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {visibleDecisions.filter((d) => d.kind !== "allocation" && d.kind !== "transfer").map((d) => (
            <DecisionRow
              key={d.id}
              decision={d}
              expanded={expanded === d.id}
              onToggle={() => setExpanded(expanded === d.id ? null : d.id)}
              onAccept={(units) => accept.mutate({ id: d.id, units })}
              onDismiss={() => dismiss.mutate(d.id)}
              busy={accept.isPending || dismiss.isPending}
              selected={selected.has(d.id)}
              onSelectedChange={(checked) => setSelected((current) => {
                const next = new Set(current);
                if (checked) next.add(d.id);
                else next.delete(d.id);
                return next;
              })}
            />
          ))}
          {groupByRoute(visibleDecisions).map((group) => <Section key={group.key} divider={false} title={`${group.source} → ${group.destination} · ${group.items.length} lines · ${group.units} units`}><div className="space-y-3">
            {group.items.map((d) => <DecisionRow key={d.id} decision={d} expanded={expanded === d.id}
              onToggle={() => setExpanded(expanded === d.id ? null : d.id)}
              onAccept={(units) => accept.mutate({ id: d.id, units })} onDismiss={() => dismiss.mutate(d.id)}
              busy={accept.isPending || dismiss.isPending} selected={selected.has(d.id)}
              onSelectedChange={(checked) => setSelected((current) => {
                const next = new Set(current);
                if (checked) next.add(d.id); else next.delete(d.id);
                return next;
              })} />)}
          </div></Section>)}
        </div>
      )}
    </div>
  );
};

function DecisionRow({
  decision: d,
  expanded,
  onToggle,
  onAccept,
  onDismiss,
  busy,
  selected,
  onSelectedChange,
}: {
  decision: Decision;
  expanded: boolean;
  onToggle: () => void;
  onAccept: (units?: number) => void;
  onDismiss: () => void;
  busy: boolean;
  selected: boolean;
  onSelectedChange: (checked: boolean) => void;
}) {
  const { formatPrice } = useFormattedCurrency();
  const [units, setUnits] = useState<number>(d.recommended_units);
  const fmt = (n: number) => formatPrice(n, d.currency, { compact: true });
  const urgency = URGENCY_STYLE[d.urgency];
  const confidence = CONFIDENCE_STYLE[d.confidence_band];
  const isOpen = d.status === "open";
  const cover = d.inputs?.days_of_cover;

  return (
    <Card padding="none" className="overflow-hidden">
      <div className="flex flex-col gap-2 p-5 lg:flex-row lg:items-start">
        {isOpen && (
          <input
            type="checkbox"
            checked={selected}
            onChange={(event) => onSelectedChange(event.target.checked)}
            aria-label={`Select ${d.sku_code ?? "decision"}`}
            className="focus-ring mt-1 h-4 w-4 shrink-0 rounded border-line accent-[var(--accent)]"
          />
        )}
        <button
          type="button"
          onClick={onToggle}
          className="focus-ring mt-0.5 shrink-0 rounded text-content-subtle transition-colors duration-fast ease-standard hover:text-content"
          aria-label={expanded ? "Hide working" : "Show working"}
          aria-expanded={expanded}
        >
          {expanded ? <ChevronDown size={18} aria-hidden="true" /> : <ChevronRight size={18} aria-hidden="true" />}
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-bold text-content">{d.sku_code ?? d.sku_id.slice(0, 8)}</span>
            <Badge variant={urgency.variant} dot>
              {urgency.label}
            </Badge>
            <Badge variant={confidence.variant}>{d.confidence}/100 readiness</Badge>
            {d.linked_alert_id && (
              <Badge variant="danger">
                <AlertTriangle size={11} /> Needs attention
              </Badge>
            )}
            {d.status !== "open" && <Badge variant="default">{d.status}</Badge>}
            {d.inputs?.lead_time_assumed && (
              <Badge variant="warning">Lead time assumed ({d.inputs.lead_time_days}-day default)</Badge>
            )}
          </div>

          <h3 className="mt-2 text-lg font-semibold tracking-tight text-content">{d.headline}</h3>

          {/* The two or three clauses that justify the number, inline. */}
          <ul className="mt-2 space-y-1">
            {d.reasons.slice(0, expanded ? d.reasons.length : 3).map((r) => (
              <li key={r.code} className="flex gap-2 text-sm text-content-muted">
                <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-content-subtle" />
                <span>{r.text}</span>
              </li>
            ))}
          </ul>

          {!expanded && d.reasons.length > 3 && (
            <button
              onClick={onToggle}
              className="focus-ring mt-2 rounded text-xs font-medium text-accent hover:underline"
            >
              Show the full working ({d.reasons.length - 3} more)
            </button>
          )}
        </div>

        <div className="flex shrink-0 flex-col gap-3 lg:w-72 xl:w-80">
          <dl className="space-y-1.5 rounded-xl bg-surface-2 p-3 text-sm">
            {typeof cover === "number" && (
              <div className="flex justify-between">
                <dt className="text-content-subtle">Cover left</dt>
                <dd className={typeof d.inputs.lead_time_days === "number" && cover <= d.inputs.lead_time_days ? "font-semibold text-rose-600 dark:text-rose-400" : "font-semibold"}>
                  {cover.toFixed(0)} days
                </dd>
              </div>
            )}
            {d.economics.revenue_protected != null && d.economics.revenue_protected > 0 && (
              <div className="flex justify-between">
                <dt className="text-content-subtle">Revenue protected</dt>
                <dd className="font-semibold text-emerald-600 dark:text-emerald-400">{fmt(d.economics.revenue_protected)}</dd>
              </div>
            )}
            {d.economics.working_capital_released != null && d.economics.working_capital_released > 0 && (
              <div className="flex justify-between">
                <dt className="text-content-subtle">vs. old policy</dt>
                <dd className="font-semibold text-emerald-600 dark:text-emerald-400">
                  −{fmt(d.economics.working_capital_released)}
                </dd>
              </div>
            )}
            {d.economics.capital_locked != null && (
              <div className="flex justify-between">
                <dt className="text-content-subtle">Capital locked up</dt>
                <dd className="font-semibold text-amber-600 dark:text-amber-400">{fmt(d.economics.capital_locked)}</dd>
              </div>
            )}
            {d.unit_cost == null && (
              <div className="flex justify-between">
                <dt className="text-content-subtle">Capital needed</dt>
                <dd className="font-semibold text-content-subtle" title="No unit cost recorded for this SKU">Unavailable</dd>
              </div>
            )}
          </dl>

          {isOpen && d.kind === "purchase_order" && (
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                value={units}
                onChange={(e) => setUnits(Number(e.target.value))}
                className="w-20 rounded-lg border border-line bg-surface px-2 py-1.5 text-sm font-semibold tabular-nums"
                aria-label="Units to order"
              />
              <Button size="sm" icon={<Check size={14} />} disabled={busy} onClick={() => onAccept(units)}>
                Accept
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={<X size={14} />}
                disabled={busy}
                onClick={onDismiss}
                aria-label="Dismiss recommendation"
                title="Dismiss recommendation"
              >
                Dismiss
              </Button>
            </div>
          )}
          {isOpen && d.kind !== "purchase_order" && (
            <div className="flex gap-2">
              <Button size="sm" icon={<Check size={14} />} disabled={busy} onClick={() => onAccept()}>
                {d.kind === "allocation" || d.kind === "transfer" ? "Accept" : "Acknowledge"}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={onDismiss}>
                Dismiss
              </Button>
            </div>
          )}
          {!isOpen && d.accepted_units != null && (
            <p className="text-xs text-content-subtle">
              Committed {d.accepted_units.toLocaleString()} units
            </p>
          )}
        </div>
      </div>

      {expanded && <div className="space-y-3 p-3"><AISummary feature="decision_explanation" label="Explain this decision" entityId={d.id} contextKey={JSON.stringify(d)} /><AISummary feature="industry_advice" label="Get industry advice" entityId={d.id} contextKey={JSON.stringify(d)} />{d.kind === "purchase_order" && d.status === "accepted" && !d.expired && <SupplierDraft key={JSON.stringify(d)} decisionId={d.id} />}<Working decision={d} /></div>}
    </Card>
  );
}

/** The full derivation. Nothing here is rounded away — it is the audit trail. */
function Working({ decision: d }: { decision: Decision }) {
  if (d.kind === "allocation" || d.kind === "transfer") return <div className="border-t border-line bg-surface-2 px-5 py-4">
    <p className="mb-3 text-sm font-semibold">Frozen planning inputs</p>
    <dl className="grid gap-2 sm:grid-cols-2">{Object.entries(d.inputs).map(([key, value]) => <div key={key}>
      <dt className="text-xs text-content-subtle">{key.charAt(0).toUpperCase() + key.slice(1).replaceAll("_", " ")}</dt>
      <dd className="break-words text-sm">{value == null ? "Unavailable" : typeof value === "object" ? JSON.stringify(value) : String(value)}</dd>
    </div>)}</dl>
    <p className="mt-3 text-xs">Baseline: {d.baseline_units} units. Advisory only — execute the move in your own system.</p>
  </div>;
  const i = d.inputs as DecisionInputs;
  const required = [i.lead_time_days, i.review_period_days, i.protection_days,
    i.demand_p50_over_window, i.demand_p90_over_window, i.sigma_over_window,
    i.service_level, i.z, i.safety_stock_units, i.order_up_to, i.on_hand_units,
    i.reserved_units, i.inbound_units, i.position_units, i.moq];
  if (required.some((value) => typeof value !== "number" || !Number.isFinite(value))) {
    return <div className="border-t border-line bg-surface-2 px-5 py-4 text-sm">
      <p role="status">Some saved planning inputs are unavailable. Review the recorded fields below; a complete derivation cannot be shown.</p>
      <dl className="mt-3 grid gap-2 sm:grid-cols-2">{Object.entries(d.inputs).map(([key, value]) => <div key={key}>
        <dt className="text-xs text-content-subtle">{key.replaceAll("_", " ")}</dt>
        <dd className="break-words">{value == null ? "Unavailable" : typeof value === "object" ? JSON.stringify(value) : String(value)}</dd>
      </div>)}</dl>
    </div>;
  }
  const rows: Array<[string, string]> = [
    ["Supplier lead time", `${i.lead_time_days} days`],
    ["Review cycle", `${i.review_period_days} days`],
    ["Protection window", `${i.protection_days} days`],
    ["Forecast demand (p50) over window", `${i.demand_p50_over_window?.toLocaleString()} units`],
    ["Pessimistic demand (p90) over window", `${i.demand_p90_over_window?.toLocaleString()} units`],
    ["Demand σ over window", `${i.sigma_over_window?.toLocaleString()} units`],
    ["Service-level target", `${(i.service_level * 100).toFixed(0)}% (z = ${i.z})`],
    ["Safety stock", `${i.safety_stock_units.toLocaleString()} units`],
    ["Order-up-to level", `${i.order_up_to.toLocaleString()} units`],
    ["On hand", `${Math.round(i.on_hand_units).toLocaleString()} units`],
    ["Reserved", `${Math.round(i.reserved_units).toLocaleString()} units`],
    ["Inbound", `${Math.round(i.inbound_units).toLocaleString()} units`],
    ["Stock position", `${Math.round(i.position_units).toLocaleString()} units`],
    ["Supplier MOQ", i.moq.toLocaleString()],
  ];
  if (i.reorder_point_units != null) rows.push(["Reorder point", `${i.reorder_point_units.toLocaleString()} units`]);
  if (i.protection_safety_stock_units != null) {
    rows.push(["Protection-window buffer", `${i.protection_safety_stock_units.toLocaleString()} units`]);
  }
  if (i.lead_time_std_days !== undefined) {
    rows.push(["Lead-time standard deviation", i.lead_time_std_days == null ? "Unavailable" : `${i.lead_time_std_days.toLocaleString()} days`]);
  }
  if (i.shelf_life_days != null) rows.push(["Shelf life", `${i.shelf_life_days.toLocaleString()} days`]);
  if (i.shelf_life_cap_units != null) rows.push(["Shelf-life cap", `${i.shelf_life_cap_units.toLocaleString()} units`]);
  if (i.stockout_cost_per_unit != null) {
    rows.push(["Cost per missed unit", `${d.currency} ${i.stockout_cost_per_unit.toLocaleString()}`]);
  }

  return (
    <div className="border-t border-line bg-surface-2/60 px-5 py-4">
      <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-content-subtle">
        <ShieldCheck size={13} /> How this number was reached
      </div>
      <dl className="grid gap-x-8 gap-y-1.5 sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-2 text-sm">
            <dt className="text-content-subtle">{k}</dt>
            <dd className="shrink-0 font-medium tabular-nums text-content">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 rounded-lg bg-surface p-3 text-xs leading-relaxed text-content-subtle">
        <span className="font-semibold text-content">Baseline comparison.</span> A spreadsheet policy
        covering p90 demand across the whole window would order{" "}
        <strong>{d.baseline_units.toLocaleString()}</strong> units. Assuming normal demand and independent weekly errors across the{" "}
        {i.protection_days} days, the model recommends <strong>{d.recommended_units.toLocaleString()}</strong> units for a {(i.service_level * 100).toFixed(0)}% target.
        {i.shelf_life_cap_units != null && <> Both quantities use the recorded shelf-life limit.</>}{" "}
        {i.weekly_interval_validation === "held_out_empirical" && <>Weekly interval coverage was checked on held-out data. </>}
        The planning-window service level is a model target.
      </p>
    </div>
  );
}

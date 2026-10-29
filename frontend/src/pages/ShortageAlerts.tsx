import { useState } from "react";
import { AISummary } from "@/components/ai/AISummary";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { AlertOctagon, AlertTriangle, CheckCircle2, Info, Settings, Calendar, FileSpreadsheet } from "@/components/ui/icons";
import type { AppIcon } from "@/components/ui/icons";
import clsx from "clsx";
import toast from "react-hot-toast";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { MetricTile } from "@/components/ui/MetricTile";
import { FilterBar } from "@/components/ui/FilterBar";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Section } from "@/components/ui/Section";
import { DataTable } from "@/components/ui/Table";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { shortageAlertsApi } from "@/api/shortageAlerts";
import { decisionsApi, type Decision } from "@/api/decisions";
import { exportApi } from "@/api/export";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { fmtDateTime } from "@/utils/format";
import type { ShortageAlert, AlertSeverity, AlertStatus } from "@/types/api";

const SEVERITY_META: Record<AlertSeverity, { color: string; icon: AppIcon; label: string }> = {
  critical: { color: "text-rose-600 dark:text-rose-400", icon: AlertOctagon, label: "Critical" },
  warning: { color: "text-amber-600 dark:text-amber-400", icon: AlertTriangle, label: "Warning" },
  info: { color: "text-sky-600 dark:text-sky-400", icon: Info, label: "Info" },
};

const STATUS_VARIANT: Record<AlertStatus, "default" | "warning" | "success"> = {
  open: "warning",
  acknowledged: "default",
  resolved: "success",
  suppressed: "default",
};

/** A cover figure is short only against a known lead time. */
const coverIsShort = (cover: number, lead: unknown) => typeof lead === "number" && cover <= lead;

export const ShortageAlertsPage = () => {
  const industry = useWorkspaceIndustry();
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<AlertStatus | "all">("open");
  const [severityFilter, setSeverityFilter] = useState<AlertSeverity | "all">(
    "all",
  );

  const alerts = useQuery({
    queryKey: ["alerts", industry, statusFilter, severityFilter],
    queryFn: () =>
      shortageAlertsApi.list({
        status: statusFilter === "all" ? undefined : statusFilter,
        severity: severityFilter === "all" ? undefined : severityFilter,
        hours: 168,
        limit: 200,
      }),
    refetchInterval: 60_000,
  });

  const rules = useQuery({
    queryKey: ["alerts", "rules", industry],
    queryFn: () => shortageAlertsApi.listRules(),
  });

  const decisions = useQuery({
    queryKey: ["decisions", industry, "alert-fallback"],
    queryFn: () => decisionsApi.list({ status: "open", limit: 200 }),
  });

  const ack = useMutation({
    mutationFn: (id: string) => shortageAlertsApi.acknowledge(id),
    onSuccess: () => {
      toast.success("Alert acknowledged");
      qc.invalidateQueries({ queryKey: ["alerts"] });
    },
  });

  const resolve = useMutation({
    mutationFn: (id: string) => shortageAlertsApi.resolve(id),
    onSuccess: () => {
      toast.success("Alert resolved");
      qc.invalidateQueries({ queryKey: ["alerts"] });
    },
  });

  const riskDecisions = (decisions.data?.decisions ?? []).filter((decision) =>
    decision.urgency === "critical" ||
    decision.urgency === "high" ||
    (typeof decision.inputs.lead_time_days === "number" &&
      (decision.inputs.days_of_cover ?? Number.POSITIVE_INFINITY) <= decision.inputs.lead_time_days),
  );
  const decisionFallbackActive = (alerts.data?.length ?? 0) === 0 && riskDecisions.length > 0;
  // Counts exist only once their source has loaded; a failed or pending load is not zero risks.
  const counts: { critical: number | null; warning: number | null; open: number | null } = decisionFallbackActive
    ? {
        critical: riskDecisions.filter((decision) => decision.urgency === "critical").length,
        warning: riskDecisions.filter((decision) => decision.urgency !== "critical").length,
        open: riskDecisions.length,
      }
    : alerts.data
      ? {
          critical: alerts.data.filter((a) => a.severity === "critical").length,
          warning: alerts.data.filter((a) => a.severity === "warning").length,
          open: alerts.data.filter((a) => a.status === "open").length,
        }
      : { critical: null, warning: null, open: null };
  const countSource = decisionFallbackActive ? "forecast" : "recorded";
  const countReason = alerts.isError ? "Alerts could not be loaded" : "Loading alerts";

  return (
    <div className="space-y-6" data-industry={industry}>
      <PageHeader
        title="Stock risks"
        description="Items likely to run short before the next supplier delivery, with a direct path to the recommended order."
        actions={
          <Button variant="secondary" size="sm" icon={<FileSpreadsheet size={14} aria-hidden="true" />}
            onClick={() => exportApi.alertsCsv(industry ?? "").catch(() => toast.error("Export failed"))}>
            Export CSV
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <MetricTile label="Critical risks" provenance={countSource} value={counts.critical} hint="Requires action now" tone={counts.critical ? "danger" : "default"} unavailableReason={countReason} icon={<AlertOctagon size={16} aria-hidden="true" />} />
        <MetricTile label="Warning signals" provenance={countSource} value={counts.warning} hint="Review this week" tone={counts.warning ? "warning" : "default"} unavailableReason={countReason} icon={<AlertTriangle size={16} aria-hidden="true" />} />
        <MetricTile label="Open alerts" provenance={countSource} value={counts.open} hint="Awaiting your review" unavailableReason={countReason} icon={<Info size={16} aria-hidden="true" />} />
      </div>

      <FilterBar
        label="Alert filters"
        activeCount={(statusFilter !== "open" ? 1 : 0) + (severityFilter !== "all" ? 1 : 0)}
        onClear={() => { setStatusFilter("open"); setSeverityFilter("all"); }}
        filters={<>
          <SegmentedControl label="Resolution status" value={statusFilter} onChange={setStatusFilter}
            options={[{ value: "all", label: "All" }, { value: "open", label: "Open" }, { value: "acknowledged", label: "Acknowledged" }, { value: "resolved", label: "Resolved" }]} />
          <SegmentedControl label="Severity" value={severityFilter} onChange={setSeverityFilter}
            options={[{ value: "all", label: "All" }, { value: "critical", label: "Critical" }, { value: "warning", label: "Warning" }, { value: "info", label: "Info" }]} />
        </>}
      />

      <div className="space-y-3">
        {alerts.isPending && <LoadingState variant="card" label="Loading stock risks" />}
        {alerts.isError && (
          <div className="rounded-2xl border border-line bg-surface">
            <ErrorState title="Stock risks could not be loaded" message="This is not an all-clear." retryLabel="Retry alerts" onRetry={() => void alerts.refetch()} />
          </div>
        )}
        {decisionFallbackActive && riskDecisions.map((decision) => (
          <DecisionRiskRow key={decision.id} decision={decision} />
        ))}
        {alerts.data && alerts.data.length === 0 && !decisionFallbackActive && !decisions.isPending && (
          <div className="rounded-2xl border border-line bg-surface">
            <EmptyState
              icon={<CheckCircle2 size={22} aria-hidden="true" />}
              title="No stock risks need action"
              description="Stock cover is currently ahead of supplier lead times. You can still inspect inventory coverage or review all purchase decisions."
              action={
                <div className="flex gap-2">
                  <Link to="/workspace/inventory"><Button size="sm" variant="secondary">View inventory</Button></Link>
                  <Link to="/workspace/decisions"><Button size="sm">Review decisions</Button></Link>
                </div>
              }
            />
          </div>
        )}
        {alerts.data?.map((a) => (
          <AlertRow key={a.id} alert={a} onAck={() => ack.mutate(a.id)} onResolve={() => resolve.mutate(a.id)} />
        ))}
      </div>

      {rules.data && rules.data.length > 0 && (
        <Section
          title={<span className="inline-flex items-center gap-2"><Settings size={16} aria-hidden="true" className="text-content-muted" />Alert thresholds</span>}
          description="The stock-cover rules currently used to surface risks."
        >
          <DataTable data={rules.data} rowKey={(r) => r.id} caption="Alert thresholds" density="compact" mobile="cards" columns={[
            { key: "scope", header: "Rule scope", rowHeader: true, priority: "primary", render: (r) => r.rule_name },
            { key: "warn", header: "Warn threshold", align: "right", render: (r) => `${Number(r.warn_coverage_days).toFixed(0)} days` },
            { key: "critical", header: "Critical threshold", align: "right", render: (r) => `${Number(r.critical_coverage_days).toFixed(0)} days` },
            { key: "inv", header: "Inventory weight", align: "right", render: (r) => `${(Number(r.inventory_weight) * 100).toFixed(0)}%` },
            { key: "p90", header: "P90 weight", align: "right", render: (r) => `${(Number(r.p90_weight) * 100).toFixed(0)}%` },
            { key: "trend", header: "Trend weight", align: "right", render: (r) => `${(Number(r.trend_weight) * 100).toFixed(0)}%` },
            { key: "cooldown", header: "Cooldown", align: "right", priority: "secondary", render: (r) => `${r.cooldown_minutes} min` },
          ]} />
        </Section>
      )}
    </div>
  );
};

const DecisionRiskRow = ({ decision }: { decision: Decision }) => {
  const cover = decision.inputs.days_of_cover;
  const critical = decision.urgency === "critical";

  return (
    <Card padding="none" className={clsx("overflow-hidden border-l-4", critical ? "border-l-rose-500" : "border-l-amber-500")}>
      <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={critical ? "danger" : "warning"}>{critical ? "Order now" : "Review this week"}</Badge>
            <span className="font-mono text-xs font-medium text-content-muted">{decision.sku_code ?? decision.sku_id.slice(0, 8)}</span>
            {typeof cover === "number" && (
              <span className={clsx("text-xs font-medium", coverIsShort(cover, decision.inputs.lead_time_days) ? "text-rose-600 dark:text-rose-400" : "text-content-muted")}>
                {cover.toFixed(0)} days cover · {decision.inputs.lead_time_days} days lead time
              </span>
            )}
          </div>
          <h3 className="t-card mt-2">{decision.headline}</h3>
          <p className="t-body mt-1">
            {decision.reasons[0]?.text ?? "Current stock is unlikely to cover demand until replenishment arrives."}
          </p>
        </div>
        <Link to="/workspace/decisions" className="shrink-0">
          <Button size="sm">Review order</Button>
        </Link>
      </div>
    </Card>
  );
};

interface RowProps {
  alert: ShortageAlert;
  onAck: () => void;
  onResolve: () => void;
}

const chip = "rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium text-content-muted";

const AlertRow = ({ alert, onAck, onResolve }: RowProps) => {
  const meta = SEVERITY_META[alert.severity];
  const Icon = meta.icon;
  return (
    <article className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-5 shadow-sm sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 flex-1 items-start gap-4">
        <div className={clsx("grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-surface-2", meta.color)}><Icon size={18} aria-hidden="true" /></div>
        <div className="min-w-0 flex-1">
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <span className={clsx("text-xs font-medium", meta.color)}>{meta.label}</span>
            <Badge variant={STATUS_VARIANT[alert.status]}>{alert.status}</Badge>
            <span className={chip}>Risk: {(alert.risk_score * 100).toFixed(0)}%</span>
            {alert.coverage_days !== null && <span className={chip}>{Number(alert.coverage_days).toFixed(1)}d cover</span>}
            {alert.trend_score !== null && <span className={chip}>Trend: {Number(alert.trend_score) >= 0 ? "+" : ""}{Number(alert.trend_score).toFixed(2)}</span>}
          </div>
          <h3 className="t-card">{alert.title}</h3>
          <p className="t-body mt-1">{alert.message}</p>
          <AISummary feature="alert_explanation" entityId={alert.id} contextKey={JSON.stringify(alert)} />
          <p className="mt-3 flex items-center gap-1.5 text-xs text-content-subtle"><Calendar size={12} aria-hidden="true" />Fired on {fmtDateTime(alert.fired_at)}</p>
        </div>
      </div>
      {(alert.status === "open" || alert.status === "acknowledged") && (
        <div className="flex shrink-0 gap-2 border-t border-line pt-3 sm:flex-col sm:border-0 sm:pt-0">
          {alert.status === "open" && <Button size="sm" variant="secondary" onClick={onAck}>Acknowledge</Button>}
          <Button size="sm" onClick={onResolve}>Resolve</Button>
        </div>
      )}
    </article>
  );
};

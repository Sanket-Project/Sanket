import { PageHeader } from "@/components/ui/PageHeader";
import { SanketAstryx } from "@/components/astryx/SanketAstryx";
import { BandCard } from "@/components/astryx/BandCard";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Award, ChevronDown, ChevronRight, Info, Target } from "@/components/ui/icons";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { DataTable, type Column } from "@/components/ui/Table";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { useFormattedCurrency } from "@/hooks/useFormattedCurrency";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { roiApi, type RoiLine, type RoiTier } from "@/api/roi";
import { ManagementReport } from "@/components/ai/ManagementReport";
import { WorkingCapitalAudit } from "@/components/roi/WorkingCapitalAudit";
import { useAuthStore } from "@/stores/auth";

const WINDOWS = [30, 90, 180, 365];
const TIER_ORDER: RoiTier[] = ["opportunity", "estimated_at_approval", "observed"];
const STATUS_LABEL: Record<string, string> = {
  estimate: "Estimate",
  measured: "Measured",
  not_measurable: "Not measurable yet",
};

type EvidenceRow = Record<string, unknown> & { __i: string };

/**
 * The ROI dashboard.
 *
 * Every figure is one of three kinds and is shown under its own heading:
 * opportunity on open recommendations, estimates frozen when a recommendation
 * was approved, and observed outcomes. Approving is a decision, not an
 * outcome, so nothing here is presented as money saved until receipts and
 * sales could prove it — and there is no grand total of unlike measures.
 */
const ROIDashboardContent = () => {
  const industry = useWorkspaceIndustry();
  const auditScope = useAuthStore((state) => `${state.tenantId}:${state.userId}`);
  const auditReadOnly = useAuthStore((state) => state.role === "viewer");
  const [windowDays, setWindowDays] = useState(90);
  const [open, setOpen] = useState<string | null>(null);
  const { formatPrice } = useFormattedCurrency();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["roi-summary", industry, windowDays],
    queryFn: () => roiApi.summary(windowDays),
  });

  const header = (
    <PageHeader
      eyebrow={<><Award size={14} aria-hidden="true" /> Return on investment</>}
      title="Value from your decisions"
      description="Estimates are labelled as estimates. Nothing here is money saved until supplier orders, receipts and sales confirm it."
      actions={<SegmentedControl label="Ledger window" size="sm" value={String(windowDays)} onChange={(v) => setWindowDays(Number(v))}
        options={WINDOWS.map((w) => ({ value: String(w), label: `${w} days` }))} />}
    />
  );

  const audit = <WorkingCapitalAudit key={`${auditScope}:${auditReadOnly}`} readOnly={auditReadOnly} />;
  if (isLoading) return <div className="space-y-3">{header}{audit}<LoadingState variant="card" label="Loading ROI ledger" /></div>;
  if (isError || !data) {
    return (
      <div className="space-y-3">
        {header}
        {audit}
        <div className="rounded-2xl surface-glass">
          <ErrorState title="The ROI ledger could not be loaded" retryLabel="Retry ledger" onRetry={() => void refetch()} />
        </div>
      </div>
    );
  }

  const nothingYet =
    data.adoption.recommendations_accepted === 0 && data.adoption.recommendations_open === 0;

  const renderValue = (line: RoiLine) => {
    if (line.unit === "currency") {
      const entries = Object.entries(line.values_by_currency ?? {});
      if (line.value === null && entries.length) {
        return entries.map(([code, v]) => formatPrice(v, code, { compact: true })).join(" · ");
      }
      if (line.value === null) return <span className="text-content-subtle">Not measurable yet</span>;
      return formatPrice(line.value, line.currency ?? data.currency, { compact: true });
    }
    if (line.value === null) return <span className="text-content-subtle">Not measurable yet</span>;
    if (line.unit === "percent") return `${line.value > 0 ? "+" : ""}${line.value}%`;
    return line.value.toLocaleString();
  };

  const renderLine = (line: RoiLine) => {
    const expanded = open === line.key;
    const hasDetails = line.details.length > 0;
    const columns: Column<EvidenceRow>[] = hasDetails
      ? Object.keys(line.details[0]).map((k) => ({
          key: k,
          header: k.replace(/_/g, " "),
          render: (r) => <span className="font-mono text-xs">{r[k] === null || r[k] === undefined ? "—" : String(r[k])}</span>,
        }))
      : [];
    return (
      <div key={line.key} className="overflow-hidden rounded-xl bg-surface-2/70">
        <button
          type="button"
          onClick={() => hasDetails && setOpen(expanded ? null : line.key)}
          disabled={!hasDetails}
          aria-expanded={hasDetails ? expanded : undefined}
          className="focus-ring flex w-full items-start gap-2 p-4 text-left disabled:cursor-default"
        >
          <span className="mt-1 shrink-0 text-content-subtle" aria-hidden="true">
            {hasDetails ? (expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />) : <Info size={16} />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="t-card">{line.label}</span>
              {line.evidence_count > 0 && (
                <Badge variant="default">
                  {line.evidence_count} record{line.evidence_count === 1 ? "" : "s"}
                </Badge>
              )}
              {!line.additive && <Badge variant="warning">Derived — not additional</Badge>}
            </span>
            <span className="mt-1.5 block text-xs leading-relaxed text-content-subtle">{line.basis}</span>
          </span>
          <span className="t-kpi shrink-0 text-right">{renderValue(line)}</span>
        </button>

        {expanded && (
          <div className="border-t border-line bg-surface px-4 py-4">
            <DataTable data={line.details.map((row, i) => ({ ...row, __i: String(i) }))} rowKey={(r) => r.__i}
              columns={columns} density="compact" caption={`Evidence for ${line.label}`} />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {header}
      {audit}
      <ManagementReport windowDays={windowDays} />
      {nothingYet ? (
        <div className="rounded-2xl surface-glass">
          <EmptyState art="trophy"
            icon={<Award size={22} aria-hidden="true" />}
            title="The ledger starts when there are recommendations to act on"
            description={
              <>
                Each approved order records what you ordered against what the old P90-cover policy
                would have ordered. That difference is an estimate made at approval — it becomes a
                saving only once the order is received and sold through.
              </>
            }
            action={
              <Link to="/workspace/decisions">
                <Button icon={<Target size={15} aria-hidden="true" />}>Review the decision queue</Button>
              </Link>
            }
          />
        </div>
      ) : (
        TIER_ORDER.map((key) => {
          const tier = data.tiers[key];
          if (!tier) return null;
          return (
            <BandCard key={key} title={tier.label}
              subtitle={`${tier.lines.length} line${tier.lines.length === 1 ? "" : "s"} · open a line to see the records behind it`}
              actions={<Badge variant={tier.status === "measured" ? "success" : "default"}>{STATUS_LABEL[tier.status] ?? tier.status}</Badge>}>
              <div className="space-y-2">{tier.lines.map(renderLine)}</div>
            </BandCard>
          );
        })
      )}

      <p className="flex gap-3 rounded-2xl border border-dashed border-line p-4 text-sm leading-relaxed text-content-muted">
        <Info size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-content-subtle" />
        {data.caveat}
      </p>
    </div>
  );
};

/** One theme wrapper above every state, so the audit keeps its state when the ledger loads. */
export const ROIDashboardPage = () => <SanketAstryx><ROIDashboardContent /></SanketAstryx>;

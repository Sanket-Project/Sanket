import { PageHeader } from "@/components/ui/PageHeader";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import toast from "react-hot-toast";
import { AlertTriangle, CheckCircle2, Eye, PlugZap, RefreshCw, Sparkles, Wrench, Gauge, AlertOctagon } from "@/components/ui/icons";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { EmptyState } from "@/components/ui/EmptyState";
import { MetricTile } from "@/components/ui/MetricTile";
import { LoadingState, QueryBoundary } from "@/components/ui/StateViews";
import { DataTable, type Column } from "@/components/ui/Table";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { AISummary } from "@/components/ai/AISummary";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { getErrorMessage } from "@/utils/errors";
import {
  dataQualityApi,
  type DataQualityFinding,
  type DataQualityFix,
  type DataQualitySeverity,
} from "@/api/dataQuality";

const SEVERITY: Record<DataQualitySeverity, { variant: "danger" | "warning" | "info"; label: string }> = {
  critical: { variant: "danger", label: "Critical" },
  warning: { variant: "warning", label: "Warning" },
  info: { variant: "info", label: "Note" },
};

function scoreTone(score: number) {
  if (score >= 90) return "success" as const;
  if (score >= 40) return "warning" as const;
  return "danger" as const;
}

type SampleRow = { index: number; values: Record<string, unknown> };

function sampleCell(v: unknown) {
  if (v === null || v === undefined) return "—";
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

/**
 * Dataset health.
 *
 * The boring feature that decides whether every other feature works. Each
 * finding says what is wrong, why it matters *for forecasting* (not in the
 * abstract), and shows real affected rows so the user can go and look.
 * Auto-fixes always preview the row count before anything is deleted.
 */
export const DataQualityPage = () => {
  const industry = useWorkspaceIndustry();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<DataQualityFinding | null>(null);
  const [pendingFix, setPendingFix] = useState<{ action: DataQualityFix; rows: number; label: string; token?: string } | null>(null);

  const report = useQuery({
    queryKey: ["data-quality", industry],
    queryFn: dataQualityApi.report,
  });
  const { isFetching, refetch } = report;

  const preview = useMutation({
    mutationFn: ({ action }: { action: DataQualityFix; label: string }) =>
      dataQualityApi.fix(action, false),
    onSuccess: (res, vars) => {
      if (res.rows_affected === 0) {
        toast.success("Nothing left to fix here");
        refetch();
        return;
      }
      setPendingFix({ action: res.action, rows: res.rows_affected, label: vars.label, token: res.preview_token });
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const apply = useMutation({
    mutationFn: (action: DataQualityFix) => dataQualityApi.fix(action, true, pendingFix?.token),
    onSuccess: (res) => {
      setPendingFix(null);
      queryClient.invalidateQueries({ queryKey: ["data-quality"] });
      toast.success(`Removed ${res.rows_affected.toLocaleString()} row(s)`);
    },
    onError: (e) => {
      setPendingFix(null);
      toast.error(getErrorMessage(e));
    },
  });

  return (
    <div className="space-y-3">
      <PageHeader
        eyebrow={<><Sparkles size={14} aria-hidden="true" /> Data quality</>}
        title="Is your data good enough?"
        description="Bad data beats good algorithms every time. These checks run over your whole dataset and tell you what to fix first."
        actions={<Button variant="secondary" icon={<RefreshCw size={15} aria-hidden="true" />} loading={isFetching} onClick={() => refetch()}>Re-run checks</Button>}
      />

      <QueryBoundary query={report} loading={<LoadingState variant="card" label="Running checks" />} errorTitle="Couldn't run the checks" retryLabel="Retry checks">
        {(data) => (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              <MetricTile icon={<Gauge size={16} aria-hidden="true" />} label="Dataset health" value={data.health_score} provenance="heuristic" tone={scoreTone(data.health_score)}
                hint={`${data.grade} · ${data.checks_run} checks · ${data.issues_found} issue${data.issues_found === 1 ? "" : "s"}`} />
              <MetricTile icon={<AlertOctagon size={16} aria-hidden="true" />} label="Critical" value={data.critical} provenance="recorded" tone={data.critical > 0 ? "danger" : "success"} />
              <MetricTile icon={<AlertTriangle size={16} aria-hidden="true" />} label="Warnings" value={data.warnings} provenance="recorded" tone={data.warnings > 0 ? "warning" : "success"} />
              <MetricTile icon={<Sparkles size={16} aria-hidden="true" />} label="Auto-fixable" value={data.fixable_automatically.length} provenance="recorded" tone={data.fixable_automatically.length > 0 ? "warning" : "success"} />
            </div>

            <AISummary feature="data_quality" />

            {data.findings.length === 0 ? (
              <Card padding="none">
                <EmptyState art="tick"
                  icon={<CheckCircle2 size={22} />}
                  title="Every check passed"
                  description="No duplicates, no gaps, no missing economics, no stale stock. Your forecasts are running on clean inputs."
                />
              </Card>
            ) : (
              <div className="space-y-3">
                {data.findings.map((f) => (
                  <FindingCard
                    key={f.key}
                    finding={f}
                    onReview={() => setOpen(f)}
                    onFix={() =>
                      f.autofix && preview.mutate({ action: f.autofix, label: f.label })
                    }
                    onRerun={() => refetch()}
                    fixing={preview.isPending}
                    rerunning={isFetching}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </QueryBoundary>

      <Drawer open={open !== null} onClose={() => setOpen(null)} width="lg" title={open?.label ?? ""}
        description={open ? `Affected rows (first ${open.sample.length})` : undefined}>
        {open && <SampleTable finding={open} />}
      </Drawer>

      <ConfirmDialog
        open={pendingFix !== null}
        onClose={() => setPendingFix(null)}
        onConfirm={() => pendingFix && apply.mutate(pendingFix.action)}
        title={`Delete ${pendingFix?.rows.toLocaleString() ?? 0} rows?`}
        message={
          `"${pendingFix?.label ?? ""}" — ${pendingFix?.rows.toLocaleString() ?? 0} row(s) will be ` +
          "permanently removed from your sales history. This cannot be undone; re-import the file " +
          "if you need them back."
        }
        confirmLabel="Delete rows"
        tone="danger"
        loading={apply.isPending}
      />
    </div>
  );
};

function SampleTable({ finding }: { finding: DataQualityFinding }) {
  const rows: SampleRow[] = finding.sample.map((values, index) => ({ index, values }));
  const columns: Column<SampleRow>[] = Object.keys(finding.sample[0] ?? {}).map((k) => ({
    key: k,
    header: k.replace(/_/g, " "),
    render: (row) => <span className="font-mono text-xs">{sampleCell(row.values[k])}</span>,
  }));
  return <DataTable data={rows} columns={columns} rowKey={(row) => String(row.index)} density="compact" caption={`Affected rows for ${finding.label}`} />;
}

function FindingCard({
  finding: f,
  onReview,
  onFix,
  onRerun,
  fixing,
  rerunning,
}: {
  finding: DataQualityFinding;
  onReview: () => void;
  onFix: () => void;
  onRerun: () => void;
  fixing: boolean;
  rerunning: boolean;
}) {
  const sev = SEVERITY[f.severity];
  const isInventoryIssue = f.key === "no_inventory_record" || f.key === "stale_inventory";
  return (
    <Card padding="none">
      <div className="flex flex-col gap-2 p-5 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="t-card">{f.label}</h3>
            <Badge variant={sev.variant} dot>
              {sev.label}
            </Badge>
            {f.count > 0 && (
              <span className="font-mono text-xs font-semibold text-content-muted">
                {f.count.toLocaleString()}
              </span>
            )}
          </div>

          <p className="mt-2 flex gap-2 text-sm leading-relaxed text-content-muted">
            <AlertTriangle size={14} className="mt-0.5 shrink-0 text-content-subtle" />
            {f.why_it_matters}
          </p>
          <p className="mt-1.5 flex gap-2 text-sm leading-relaxed text-content-muted">
            <Wrench size={14} className="mt-0.5 shrink-0 text-content-subtle" />
            {f.how_to_fix}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 lg:max-w-[360px] lg:justify-end">
          {f.autofix ? (
            <Button size="sm" loading={fixing} onClick={onFix}>
              Review auto-fix
            </Button>
          ) : isInventoryIssue ? (
            <Link
              to="/workspace/integrations"
              className="btn-primary px-3 py-1.5 text-xs"
            >
              <PlugZap size={14} aria-hidden="true" />
              Reconnect inventory
            </Link>
          ) : null}

          {f.sample.length > 0 && (
            <Button size="sm" variant="secondary" icon={<Eye size={14} aria-hidden="true" />} onClick={onReview}>
              Review rows
            </Button>
          )}

          <Button
            size="sm"
            variant="ghost"
            icon={<RefreshCw size={14} />}
            loading={rerunning}
            onClick={onRerun}
          >
            Re-run
          </Button>
        </div>
      </div>
    </Card>
  );
}

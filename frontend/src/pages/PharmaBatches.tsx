import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "@/components/ui/icons";
import toast from "react-hot-toast";
import { pharmaApi } from "@/api/pharma";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { LoadingState, QueryBoundary, UnavailableState } from "@/components/ui/StateViews";
import { DataTable, type Column } from "@/components/ui/Table";
import { fmtCompact, fmtDate } from "@/utils/format";
import { getErrorMessage } from "@/utils/errors";
import { useAuthStore } from "@/stores/auth";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import type { PharmaBatchExpiring } from "@/types/api";

const WINDOWS = ["30", "60", "90", "180"] as const;
type ExpiryWindow = (typeof WINDOWS)[number];

export const PharmaBatchesPage = () => {
  const role = useAuthStore((s) => s.role);
  const activeIndustry = useWorkspaceIndustry();
  const [days, setDays] = useState<ExpiryWindow>("90");
  const [confirming, setConfirming] = useState<PharmaBatchExpiring | null>(null);
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ["pharma-expiring", Number(days)],
    queryFn: () => pharmaApi.expiringBatches(Number(days)),
    enabled: activeIndustry === "pharma",
  });

  const release = useMutation({
    mutationFn: (id: string) => pharmaApi.releaseBatch(id),
    onSuccess: (r) => {
      toast.success(`Batch ${r.lot_number} released`);
      qc.invalidateQueries({ queryKey: ["pharma-expiring"] });
      qc.invalidateQueries({ queryKey: ["pharma-overview"] });
      setConfirming(null);
    },
    onError: (e: unknown) => {
      toast.error(getErrorMessage(e, "Release failed"));
    },
  });

  if (activeIndustry !== "pharma") {
    return (
      <div className="grid min-h-[60vh] place-items-center">
        <UnavailableState
          title="Pharma industry required"
          reason="GxP batch management is only available in pharmaceutical workspaces. This workspace is set up for another industry, and a workspace's industry can't be changed."
        />
      </div>
    );
  }

  const canRelease = role === "owner" || role === "admin";

  const cols: Column<PharmaBatchExpiring>[] = [
    {
      key: "lot",
      header: "Lot Number",
      rowHeader: true,
      priority: "primary",
      sortValue: (b) => b.lot_number,
      render: (b) => <span className="font-mono text-xs">{b.lot_number}</span>,
    },
    { key: "ndc", header: "NDC", render: (b) => b.ndc_code ?? "—" },
    {
      key: "expiry",
      header: "Expiry",
      sortValue: (b) => new Date(b.expiry_date).getTime(),
      render: (b) => {
        const ms = new Date(b.expiry_date).getTime() - Date.now();
        const dleft = Math.floor(ms / 86_400_000);
        return (
          <Badge variant={dleft < 30 ? "danger" : dleft < 60 ? "warning" : "info"}>
            {fmtDate(b.expiry_date)} ({dleft}d)
          </Badge>
        );
      },
    },
    {
      key: "qty",
      header: "Qty Remaining",
      align: "right",
      sortValue: (b) => b.quantity_remaining,
      render: (b) => fmtCompact(b.quantity_remaining),
    },
    {
      key: "cc",
      header: "Cold Chain",
      align: "center",
      render: (b) => (b.cold_chain_required ? <Badge variant="info">Required</Badge> : "—"),
    },
    {
      key: "action",
      header: "Action",
      align: "right",
      render: (b) =>
        canRelease ? (
          <Button
            size="sm"
            variant="secondary"
            icon={<ShieldCheck size={13} aria-hidden="true" />}
            onClick={() => setConfirming(b)}
          >
            QA Release
          </Button>
        ) : (
          <Badge>View only</Badge>
        ),
    },
  ];

  return (
    <div className="space-y-3">
      <PageHeader
        title="GxP Batches"
        eyebrow={<Badge variant="success">21 CFR Part 11</Badge>}
        description="Pharma batch traceability — every action is written to the immutable audit log"
        actions={
          <SegmentedControl
            label="Expiry window"
            size="sm"
            value={days}
            onChange={setDays}
            options={WINDOWS.map((d) => ({ value: d, label: `≤ ${d}d` }))}
          />
        }
      />

      <QueryBoundary query={query} loading={<LoadingState variant="table" label="Loading batches" />} errorTitle="Batch expiry unavailable" retryLabel="Retry batches">
        {(data) => (
          <Section title={`${data.count} batches expiring within ${days} days`}>
            <DataTable
              data={data.batches}
              columns={cols}
              rowKey={(b) => b.id}
              mobile="cards"
              caption="Batches at expiry risk"
              empty="No batches at expiry risk in this window."
            />
          </Section>
        )}
      </QueryBoundary>

      <Modal
        open={!!confirming}
        onClose={() => setConfirming(null)}
        title="Confirm QA Release"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirming(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={release.isPending}
              onClick={() => confirming && release.mutate(confirming.id)}
            >
              Release batch
            </Button>
          </>
        }
      >
        <p className="text-sm text-content-muted">
          You are about to release lot <b className="font-mono">{confirming?.lot_number}</b> from quarantine to{" "}
          <b>RELEASED</b> status. This action requires QA authorization and will be recorded in the GxP audit
          trail with your user ID, IP, and timestamp.
        </p>
        <p className="text-xs text-content-subtle mt-3">
          Cold-chain temperature records must be present for cold-chain batches; the server
          will reject the release otherwise.
        </p>
      </Modal>
    </div>
  );
};

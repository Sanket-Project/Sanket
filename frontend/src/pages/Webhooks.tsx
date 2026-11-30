import { PageHeader } from "@/components/ui/PageHeader";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  RefreshCw,
  Trash2,
  Copy,
  Check,
  Code,
  Terminal,
  Calendar,
  AlertCircle,
  Play
} from "@/components/ui/icons";
import toast from "react-hot-toast";
import {
  webhooksApi,
  eventTypesFor,
  type WebhookEndpoint,
  type WebhookDelivery,
} from "@/api/webhooks";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Drawer } from "@/components/ui/Drawer";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Section } from "@/components/ui/Section";
import { LoadingState, QueryBoundary } from "@/components/ui/StateViews";
import { DataTable, type Column } from "@/components/ui/Table";
import { Tabs } from "@/components/ui/Tabs";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { fmtRelative, fmtDateTime } from "@/utils/format";
import { getErrorMessage } from "@/utils/errors";

const STATUS_VARIANT: Record<
  WebhookDelivery["status"],
  "success" | "warning" | "danger" | "default"
> = {
  pending: "warning",
  succeeded: "success",
  failed: "danger",
  dead_letter: "danger",
};

const CopyButton = ({ text, className = "" }: { text: string; className?: string }) => {
  const [copied, setCopied] = useState(false);
  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success("Copied to clipboard");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy. Select the text and copy it manually.");
    }
  };
  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label="Copy to clipboard"
      className={`focus-ring rounded-lg p-1.5 text-content-subtle transition-colors duration-fast ease-standard hover:bg-accent-soft hover:text-accent focus-visible:opacity-100 ${className}`}
    >
      {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
    </button>
  );
};

const InspectorCell = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="min-w-0 rounded-xl border border-line p-2.5">
    <dt className="t-label">{label}</dt>
    <dd className="mt-1 truncate text-xs font-medium text-content">{children}</dd>
  </div>
);

export const WebhooksPage = () => {
  const qc = useQueryClient();
  const [openCreate, setOpenCreate] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [revealedSecret, setRevealedSecret] = useState<{ id: string; secret: string } | null>(null);
  const [selectedDelivery, setSelectedDelivery] = useState<WebhookDelivery | null>(null);

  const endpoints = useQuery({
    queryKey: ["webhooks", "endpoints"],
    queryFn: webhooksApi.list,
  });
  const deliveries = useQuery({
    queryKey: ["webhooks", "deliveries"],
    queryFn: () => webhooksApi.deliveries({ limit: 50 }),
    refetchInterval: 15_000,
  });

  const create = useMutation({
    mutationFn: webhooksApi.create,
    onSuccess: (r) => {
      toast.success("Webhook endpoint created");
      setRevealedSecret({ id: r.id, secret: r.secret });
      qc.invalidateQueries({ queryKey: ["webhooks"] });
      setOpenCreate(false);
    },
    onError: (e: unknown) => {
      toast.error(getErrorMessage(e, "Failed to create endpoint"));
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => webhooksApi.remove(id),
    onSuccess: () => {
      toast.success("Endpoint removed");
      qc.invalidateQueries({ queryKey: ["webhooks"] });
    },
    onError: (e: unknown) => {
      toast.error(getErrorMessage(e, "Failed to remove endpoint"));
    },
  });

  const retry = useMutation({
    mutationFn: (id: number) => webhooksApi.retry(id),
    onSuccess: () => {
      toast.success("Retry queued successfully");
      qc.invalidateQueries({ queryKey: ["webhooks"] });
      // If we are looking at the details modal of the delivery we just retried, close it or refresh active status
      setSelectedDelivery(null);
    },
    onError: (e: unknown) => {
      toast.error(getErrorMessage(e, "Failed to queue the retry"));
    },
  });

  const endpointCols: Column<WebhookEndpoint>[] = [
    {
      key: "url",
      header: "Endpoint URL",
      rowHeader: true,
      priority: "primary",
      sortValue: (e) => e.url,
      render: (e) => (
        <div className="flex items-center gap-2 group max-w-[480px]">
          <div className="truncate flex-1">
            <div className="font-mono text-xs text-content font-semibold truncate">
              {e.url}
            </div>
            {e.description && (
              <div className="text-xs text-content-subtle mt-0.5 font-medium">{e.description}</div>
            )}
          </div>
          <CopyButton text={e.url} className="opacity-0 group-hover:opacity-100 shrink-0" />
        </div>
      ),
    },
    {
      key: "events",
      header: "Subscribed Events",
      render: (e) => (
        <div className="flex flex-wrap gap-1 max-w-[280px]">
          {e.enabled_events.slice(0, 2).map((ev) => (
            <Badge key={ev} variant="primary" className="font-mono text-[9px]">
              {ev.split(".")[1] || ev}
            </Badge>
          ))}
          {e.enabled_events.length > 2 && (
            <Badge variant="default" className="font-mono text-[9px] bg-surface text-content-muted">
              +{e.enabled_events.length - 2} more
            </Badge>
          )}
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      sortValue: (e) => (e.is_active ? "Active" : "Paused"),
      render: (e) =>
        e.is_active ? (
          <Badge variant="success">Active</Badge>
        ) : (
          <Badge variant="warning">Paused</Badge>
        ),
    },
    {
      key: "failures",
      header: "Failures",
      align: "center",
      sortValue: (e) => e.failure_count,
      render: (e) =>
        e.failure_count > 0 ? (
          <Badge variant="danger">
            {e.failure_count}
          </Badge>
        ) : (
          <span className="text-content-subtle text-xs font-semibold">0</span>
        ),
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      render: (e) => (
        <Button
          variant="ghost"
          size="sm"
          icon={<Trash2 size={13} />}
          className="text-content-subtle hover:text-rose-600 dark:hover:text-rose-400"
          onClick={(ev) => {
            ev.stopPropagation();
            setConfirmDeleteId(e.id);
          }}
        >
          Delete
        </Button>
      ),
    },
  ];

  const deliveryCols: Column<WebhookDelivery>[] = [
    {
      key: "event",
      header: "Event Trigger",
      rowHeader: true,
      priority: "primary",
      sortValue: (d) => d.event_type,
      render: (d) => <span className="font-mono text-xs font-semibold text-content">{d.event_type}</span>,
    },
    {
      key: "status",
      header: "Delivery Status",
      sortValue: (d) => d.status,
      render: (d) => <Badge variant={STATUS_VARIANT[d.status]}>{d.status}</Badge>,
    },
    {
      key: "attempts",
      header: "Attempts",
      align: "center",
      sortValue: (d) => d.attempt_count,
      render: (d) => <span className="font-mono text-xs font-semibold text-content-muted">{d.attempt_count}</span>,
    },
    {
      key: "response",
      header: "Response Code",
      render: (d) =>
        d.response_status != null ? (
          <Badge
            variant={
              d.response_status < 300
                ? "success"
                : d.response_status < 500
                ? "warning"
                : "danger"
            }
            className="font-mono"
          >
            HTTP {d.response_status}
          </Badge>
        ) : (
          <span className="text-content-subtle text-xs font-medium">—</span>
        ),
    },
    {
      key: "when",
      header: "Delivered",
      sortValue: (d) => new Date(d.delivered_at ?? d.created_at).getTime(),
      render: (d) => (
        <span
          title={fmtDateTime(d.delivered_at ?? d.created_at)}
          className="text-content-subtle text-xs font-medium"
        >
          {fmtRelative(d.delivered_at ?? d.created_at)}
        </span>
      ),
    },
    {
      key: "retry",
      header: "Retry",
      align: "right",
      render: (d) =>
        d.status === "failed" || d.status === "dead_letter" ? (
          <Button
            size="sm"
            variant="secondary"
            icon={<RefreshCw size={12} />}
            loading={retry.isPending}
            className="h-8"
            onClick={(ev) => {
              ev.stopPropagation();
              retry.mutate(d.id);
            }}
          >
            Retry
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Webhooks"
        description="Manage developer endpoint routes, monitor live telemetry, and review delivery history."
        actions={<Button icon={<Plus size={15} aria-hidden="true" />} onClick={() => setOpenCreate(true)}>New Endpoint</Button>}
      />

      <Section title="Active Integrations" divider={false} actions={endpoints.data && <Badge variant="primary">{endpoints.data.length}</Badge>}>
        <QueryBoundary query={endpoints} loading={<LoadingState variant="table" label="Loading endpoints" />} errorTitle="Couldn't load endpoints" retryLabel="Retry endpoints">
          {(rows) => (
            <DataTable
              data={rows}
              columns={endpointCols}
              rowKey={(e) => e.id}
              mobile="cards"
              caption="Webhook endpoints"
              empty="No webhook endpoints configured yet."
            />
          )}
        </QueryBoundary>
      </Section>

      <Section title="Real-time Deliveries" description="Click a row to inspect its payload.">
        <QueryBoundary query={deliveries} loading={<LoadingState variant="table" label="Loading deliveries" />} errorTitle="Couldn't load deliveries" retryLabel="Retry deliveries">
          {(rows) => (
            <DataTable
              data={rows}
              columns={deliveryCols}
              rowKey={(d) => String(d.id)}
              mobile="cards"
              caption="Webhook deliveries"
              onRowClick={setSelectedDelivery}
              empty="No webhook deliveries recorded yet."
            />
          )}
        </QueryBoundary>
      </Section>

      {/* Modal - Create Endpoint */}
      <CreateModal
        open={openCreate}
        onClose={() => setOpenCreate(false)}
        onSubmit={(body) => create.mutate(body)}
        pending={create.isPending}
      />

      {/* Modal - Save Secret (Only Shown Once) */}
      <Modal
        open={!!revealedSecret}
        onClose={() => setRevealedSecret(null)}
        title="Signing Secret Generated"
        footer={
          <Button onClick={() => setRevealedSecret(null)}>I've Saved It Safely</Button>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-content-muted leading-relaxed">
            This secret signature will <strong className="font-semibold text-content">only be shown once</strong>. Copy and save it immediately to securely verify the HMAC signature header on incoming payloads.
          </p>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 p-3">
            <span className="font-mono text-xs text-content font-semibold truncate select-all">
              {revealedSecret?.secret}
            </span>
            <CopyButton text={revealedSecret?.secret ?? ""} />
          </div>

          <div className="flex gap-2.5 items-start rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs font-medium leading-relaxed text-amber-800 dark:text-amber-200">
            <AlertCircle size={15} aria-hidden="true" className="shrink-0 mt-0.5" />
            <div>
              Verification header format is: <code className="rounded border border-amber-500/30 px-1 py-0.5 font-mono text-[11px]">X-Sanket-Signature</code>. Use your endpoint code to recalculate the HMAC SHA256 hex digest using this key.
            </div>
          </div>
        </div>
      </Modal>

      <Drawer
        open={!!selectedDelivery}
        onClose={() => setSelectedDelivery(null)}
        width="lg"
        title="Delivery Inspector"
        description={selectedDelivery && <span className="font-mono text-xs">ID: {selectedDelivery.event_id}</span>}
        footer={
          selectedDelivery && (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-medium text-content-muted">
                <Calendar size={13} aria-hidden="true" className="text-content-subtle" />
                {fmtDateTime(selectedDelivery.created_at)}
              </span>
              <div className="flex items-center gap-2">
                {(selectedDelivery.status === "failed" || selectedDelivery.status === "dead_letter") && (
                  <Button
                    variant="primary"
                    size="sm"
                    icon={<Play size={12} aria-hidden="true" />}
                    loading={retry.isPending}
                    onClick={() => retry.mutate(selectedDelivery.id)}
                  >
                    Re-deliver Payload
                  </Button>
                )}
                <Button variant="secondary" size="sm" onClick={() => setSelectedDelivery(null)}>
                  Close
                </Button>
              </div>
            </div>
          )
        }
      >
        {selectedDelivery && (
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <InspectorCell label="Event Trigger"><span className="font-mono">{selectedDelivery.event_type}</span></InspectorCell>
              <InspectorCell label="Status"><Badge variant={STATUS_VARIANT[selectedDelivery.status]}>{selectedDelivery.status}</Badge></InspectorCell>
              <InspectorCell label="Attempt Count">{selectedDelivery.attempt_count} / 5</InspectorCell>
              <InspectorCell label="Response Status">
                {selectedDelivery.response_status != null ? (
                  <Badge variant={selectedDelivery.response_status < 300 ? "success" : "danger"} className="font-mono">
                    HTTP {selectedDelivery.response_status}
                  </Badge>
                ) : "None"}
              </InspectorCell>
            </dl>

            <Tabs
              label="Delivery detail"
              tabs={[
                {
                  value: "payload",
                  label: <span className="inline-flex items-center gap-1.5"><Terminal size={12} aria-hidden="true" />Request JSON Payload</span>,
                  content: (
                    <div className="relative">
                      <div className="absolute right-2 top-2 z-10">
                        <CopyButton text={JSON.stringify(selectedDelivery.payload, null, 2)} />
                      </div>
                      <pre className="max-h-[350px] overflow-auto rounded-xl border border-line bg-surface-2 p-4 font-mono text-xs text-content">
                        {JSON.stringify(selectedDelivery.payload, null, 2)}
                      </pre>
                    </div>
                  ),
                },
                {
                  value: "response",
                  label: <span className="inline-flex items-center gap-1.5"><Code size={12} aria-hidden="true" />Response Header Body</span>,
                  content: selectedDelivery.response_body ? (
                    <pre className="max-h-[350px] overflow-auto rounded-xl border border-line bg-surface-2 p-4 font-mono text-xs text-content">
                      {selectedDelivery.response_body}
                    </pre>
                  ) : (
                    <p className="rounded-xl border border-line p-8 text-center text-sm text-content-subtle">
                      No response headers or body were received back from your webhook endpoint.
                    </p>
                  ),
                },
              ]}
            />
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={!!confirmDeleteId}
        title="Delete webhook endpoint?"
        message={
          <p className="text-sm text-content-muted dark:text-content-subtle">
            This will permanently remove the endpoint and stop all future deliveries. In-flight
            deliveries will not be retried.
          </p>
        }
        confirmLabel="Delete endpoint"
        tone="danger"
        loading={remove.isPending}
        onConfirm={() => {
          if (confirmDeleteId) remove.mutate(confirmDeleteId);
          setConfirmDeleteId(null);
        }}
        onClose={() => setConfirmDeleteId(null)}
      />
    </div>
  );
};

const CreateModal = ({
  open,
  onClose,
  onSubmit,
  pending,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (body: { url: string; enabled_events: string[]; description?: string }) => void;
  pending: boolean;
}) => {
  const industry = useWorkspaceIndustry();
  const events = eventTypesFor(industry);
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [selected, setSelected] = useState<string[]>([]);

  const toggle = (ev: string) =>
    setSelected((s) =>
      s.includes(ev) ? s.filter((e) => e !== ev) : [...s, ev],
    );

  const selectAll = () => setSelected([...events]);
  const selectNone = () => setSelected([]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add Webhook Endpoint"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} size="sm">
            Cancel
          </Button>
          <Button
            loading={pending}
            disabled={!url || selected.length === 0 || !url.startsWith("https://")}
            onClick={() =>
              onSubmit({
                url,
                enabled_events: selected,
                description: description || undefined,
              })
            }
            size="sm"
          >
            Create Connection
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Input
          label="Endpoint URL (HTTPS only)"
          placeholder="https://your-domain.com/webhooks/sanket"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <Input
          label="Description"
          placeholder="Describe when and how this consumer route is triggered"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        
        <div>
          <div className="flex justify-between items-center mb-2">
            <label className="label mb-0">Subscribe to Event Triggers</label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={selectAll}
                className="focus-ring rounded-md bg-accent-soft px-2 py-1 text-xs font-medium text-accent"
              >
                Select All
              </button>
              <button
                type="button"
                onClick={selectNone}
                className="focus-ring rounded-md bg-surface-2 px-2 py-1 text-xs font-medium text-content-muted hover:text-content"
              >
                Clear
              </button>
            </div>
          </div>
          
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
            {events.map((ev) => {
              const isSelected = selected.includes(ev);
              return (
                <label
                  key={ev}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border cursor-pointer transition-colors duration-fast ease-standard select-none focus-within:outline focus-within:outline-2 focus-within:outline-accent ${
                    isSelected
                      ? "bg-accent-soft border-accent/20 text-accent"
                      : "bg-surface border-line text-content-muted hover:border-line-strong"
                  }`}
                >
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={isSelected}
                    onChange={() => toggle(ev)}
                  />
                  <div className={`h-4.5 w-4.5 rounded-md border flex items-center justify-center transition-colors ${
                    isSelected ? "bg-accent border-accent text-accent-fg" : "border-line-strong bg-surface"
                  }`}>
                    {isSelected && <Check size={12} className="stroke-[3.5]" />}
                  </div>
                  <span className="font-mono text-xs font-semibold tracking-tight">{ev}</span>
                </label>
              );
            })}
          </div>
        </div>
      </div>
    </Modal>
  );
};

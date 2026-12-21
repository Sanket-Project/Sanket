import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { VStack } from "@astryxdesign/core/Stack";
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from "@astryxdesign/core/Table";
import { adminApi, adminKeys, type Connection, type IntegrationErrorDetail } from "@/api/admin";
import { AdminQuery } from "@/components/admin/AdminQuery";
import { formatUtcDateTime, NONE_YET } from "@/components/admin/format";
import { CONNECTION_STATUS_LABEL, humanize, labelFor } from "@/components/admin/labels";
import { Gated, SupportPrompt } from "@/components/admin/SupportPrompt";
import { LoadingState } from "@/components/ui/StateViews";
import { CODE_NOT_RECORDED, errorCodeText } from "./errorCodes";
import { TableSection } from "./TableSection";

/** The code and what it means. A row in error with no code predates the code list. */
function ErrorCell({ connection, onRead }: { connection: Connection; onRead: () => void }) {
  const readButton = connection.has_error_detail ? (
    <span>
      <Button label="Read the error message" size="sm" onClick={onRead} />
    </span>
  ) : null;
  if (connection.error_code === null) {
    return (
      <span className="flex flex-col items-start gap-1">
        <span>{connection.status === "error" ? CODE_NOT_RECORDED : "No error"}</span>
        {readButton}
      </span>
    );
  }
  return (
    <span className="flex flex-col items-start gap-1">
      <code className="text-xs">{connection.error_code}</code>
      <span>{errorCodeText(connection.error_code)}</span>
      {readButton}
    </span>
  );
}

/** Gated 🔒: the provider's own words can quote customer data. */
function ErrorText({ tenantId, connectionId }: { tenantId: string; connectionId: string }) {
  const query = useQuery({
    queryKey: adminKeys.customerTab(tenantId, "integration_error", { connection_id: connectionId }),
    queryFn: ({ signal }) => adminApi.integrationError(tenantId, connectionId, signal),
  });
  return (
    <AdminQuery<IntegrationErrorDetail> query={query} title="Error message" onSupportRequired={() => <SupportPrompt refused />}>
      {(detail) => (
        <VStack gap={2}>
          {detail.error_code && <span className="t-body">{`${detail.error_code}: ${errorCodeText(detail.error_code)}`}</span>}
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded bg-surface-2 p-2 text-xs">
            {detail.error_message ?? "The provider gave no message."}
          </pre>
          {detail.status_changed_at && (
            <span className="t-body text-content-subtle">{`In this state since ${formatUtcDateTime(detail.status_changed_at)}`}</span>
          )}
        </VStack>
      )}
    </AdminQuery>
  );
}

function ErrorDialog({ tenantId, connection, onClose }: { tenantId: string; connection: Connection; onClose: () => void }) {
  const close = (isOpen: boolean) => {
    if (!isOpen) onClose();
  };
  return (
    <Dialog isOpen onOpenChange={close} width={560}>
      <DialogHeader title={`${humanize(connection.provider)}: error message`} onOpenChange={close} />
      <Gated onAction={onClose}>
        <ErrorText tenantId={tenantId} connectionId={connection.connection_id} />
      </Gated>
    </Dialog>
  );
}

function LastSync({ connection }: { connection: Connection }) {
  if (!connection.last_sync_at) return <>{NONE_YET}</>;
  return (
    <span className="flex flex-col">
      <span>{formatUtcDateTime(connection.last_sync_at)}</span>
      {connection.last_sync_status && (
        <span className="text-xs text-content-subtle">{humanize(connection.last_sync_status)}</span>
      )}
    </span>
  );
}

/** Each connection's provider, status, last sync and error code. The provider's error text is gated. */
export function IntegrationsTab({ tenantId }: { tenantId: string }) {
  const [reading, setReading] = useState<Connection | null>(null);
  const query = useQuery({
    queryKey: adminKeys.customerTab(tenantId, "integrations"),
    queryFn: ({ signal }) => adminApi.customerIntegrations(tenantId, signal),
  });
  return (
    <>
      <AdminQuery<Connection[]>
        query={query}
        title="Integrations"
        loading={<LoadingState variant="card" label="Loading integrations" />}
      >
        {(connections) => (
          <TableSection title="Integrations" isEmpty={connections.length === 0}>
            <Table density="compact">
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>Provider</TableHeaderCell>
                  <TableHeaderCell>Status</TableHeaderCell>
                  <TableHeaderCell>Last sync</TableHeaderCell>
                  <TableHeaderCell>Error</TableHeaderCell>
                  <TableHeaderCell>Status since</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {connections.map((c) => (
                  <TableRow key={c.connection_id}>
                    <TableCell>{humanize(c.provider)}</TableCell>
                    <TableCell>{labelFor(CONNECTION_STATUS_LABEL, c.status)}</TableCell>
                    <TableCell>
                      <LastSync connection={c} />
                    </TableCell>
                    <TableCell>
                      <ErrorCell connection={c} onRead={() => setReading(c)} />
                    </TableCell>
                    <TableCell>{c.status_changed_at ? formatUtcDateTime(c.status_changed_at) : NONE_YET}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableSection>
        )}
      </AdminQuery>
      {reading && <ErrorDialog tenantId={tenantId} connection={reading} onClose={() => setReading(null)} />}
    </>
  );
}

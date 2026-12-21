import { useQuery } from "@tanstack/react-query";
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from "@astryxdesign/core/Table";
import { adminApi, adminKeys, type Connection } from "@/api/admin";
import { AdminQuery } from "@/components/admin/AdminQuery";
import { formatUtcDateTime, NONE_YET } from "@/components/admin/format";
import { CONNECTION_STATUS_LABEL, humanize, labelFor } from "@/components/admin/labels";
import { LoadingState } from "@/components/ui/StateViews";
import { CODE_NOT_RECORDED, errorCodeText } from "./errorCodes";
import { TableSection } from "./TableSection";

/** The code and what it means. A row in error with no code predates the code list. */
function ErrorCell({ connection }: { connection: Connection }) {
  if (connection.error_code === null) {
    return connection.status === "error" ? <span>{CODE_NOT_RECORDED}</span> : <span>No error</span>;
  }
  return (
    <span className="flex flex-col">
      <code className="text-xs">{connection.error_code}</code>
      <span>{errorCodeText(connection.error_code)}</span>
    </span>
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
  const query = useQuery({
    queryKey: adminKeys.customerTab(tenantId, "integrations"),
    queryFn: ({ signal }) => adminApi.customerIntegrations(tenantId, signal),
  });
  return (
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
                    <ErrorCell connection={c} />
                  </TableCell>
                  <TableCell>{c.status_changed_at ? formatUtcDateTime(c.status_changed_at) : NONE_YET}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableSection>
      )}
    </AdminQuery>
  );
}

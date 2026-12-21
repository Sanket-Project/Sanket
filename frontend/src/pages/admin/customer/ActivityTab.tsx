import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import type { IconType } from "@astryxdesign/core/Icon";
import { Pagination } from "@astryxdesign/core/Pagination";
import { VStack } from "@astryxdesign/core/Stack";
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { adminApi, adminKeys, type TenantAuditDetail, type TenantAuditItem, type TenantAuditPage } from "@/api/admin";
import { AdminQuery } from "@/components/admin/AdminQuery";
import { formatUtcDateTime, NONE_YET } from "@/components/admin/format";
import { humanize } from "@/components/admin/labels";
import { Gated, SupportPrompt } from "@/components/admin/SupportPrompt";
import { useDebounced } from "@/components/admin/useDebounced";
import { Search } from "@/components/ui/icons";
import { LoadingState } from "@/components/ui/StateViews";
import { TableSection } from "./TableSection";

const PAGE_SIZE = 25;
const MAX_ACTION = 100;

const entityText = (item: TenantAuditItem) =>
  item.entity_id ? `${humanize(item.entity_type)} ${item.entity_id}` : humanize(item.entity_type);

const json = (value: unknown) => (value === null || value === undefined ? NONE_YET : JSON.stringify(value, null, 2));

function Values({ tenantId, auditId }: { tenantId: string; auditId: number }) {
  const query = useQuery({
    queryKey: adminKeys.customerTab(tenantId, "audit_entry", { audit_id: auditId }),
    queryFn: ({ signal }) => adminApi.auditEntry(tenantId, auditId, signal),
  });
  return (
    <AdminQuery<TenantAuditDetail> query={query} title="Audit values" onSupportRequired={() => <SupportPrompt refused />}>
      {(entry) => (
        <VStack gap={3}>
          <Text type="supporting">{`${entry.action} · ${formatUtcDateTime(entry.occurred_at)}`}</Text>
          <VStack gap={1}>
            <Text type="label">Before</Text>
            <pre className="max-h-64 overflow-auto rounded bg-surface-2 p-2 text-xs">{json(entry.old_value)}</pre>
          </VStack>
          <VStack gap={1}>
            <Text type="label">After</Text>
            <pre className="max-h-64 overflow-auto rounded bg-surface-2 p-2 text-xs">{json(entry.new_value)}</pre>
          </VStack>
        </VStack>
      )}
    </AdminQuery>
  );
}

function ValuesDialog({ tenantId, item, onClose }: { tenantId: string; item: TenantAuditItem; onClose: () => void }) {
  return (
    <Dialog isOpen onOpenChange={(isOpen) => { if (!isOpen) onClose(); }} width={560}>
      <DialogHeader title={`What changed: ${item.action}`} onOpenChange={(isOpen) => { if (!isOpen) onClose(); }} />
      <Gated onAction={onClose}>
        <Values tenantId={tenantId} auditId={item.audit_id} />
      </Gated>
    </Dialog>
  );
}

function AuditTable({ items, onShow }: { items: TenantAuditItem[]; onShow: (item: TenantAuditItem) => void }) {
  return (
    <Table density="compact">
      <TableHeader>
        <TableRow>
          <TableHeaderCell>Action</TableHeaderCell>
          <TableHeaderCell>Entity</TableHeaderCell>
          <TableHeaderCell>User</TableHeaderCell>
          <TableHeaderCell>Time</TableHeaderCell>
          <TableHeaderCell>Values</TableHeaderCell>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item) => (
          <TableRow key={item.audit_id}>
            <TableCell>
              <code className="text-xs">{item.action}</code>
            </TableCell>
            <TableCell>{entityText(item)}</TableCell>
            <TableCell>{item.user_email ?? "System"}</TableCell>
            <TableCell>{formatUtcDateTime(item.occurred_at)}</TableCell>
            <TableCell>
              {item.has_values ? <Button label="Show values" size="sm" onClick={() => onShow(item)} /> : null}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** What happened in the workspace and who did it. Changed values open only inside a support session. */
export function ActivityTab({ tenantId }: { tenantId: string }) {
  const [text, setText] = useState("");
  const [page, setPage] = useState(1);
  const [showing, setShowing] = useState<TenantAuditItem | null>(null);
  const action = useDebounced(text.trim().slice(0, MAX_ACTION), 200);
  const params = { action: action || undefined, page, page_size: PAGE_SIZE };
  const query = useQuery({
    queryKey: adminKeys.customerTab(tenantId, "audit", params),
    queryFn: ({ signal }) => adminApi.customerAudit(tenantId, params, signal),
    placeholderData: keepPreviousData,
  });

  return (
    <VStack gap={3}>
      <TextInput
        type="search"
        size="sm"
        label="Filter by action"
        isLabelHidden
        placeholder="Action, for example import or sku.updated"
        startIcon={Search as unknown as IconType}
        value={text}
        autoComplete="off"
        onChange={(value) => {
          setText(value);
          setPage(1);
        }}
      />
      <AdminQuery<TenantAuditPage>
        query={query}
        title="Activity & audit"
        loading={<LoadingState variant="card" label="Loading activity" />}
      >
        {(data) => (
          <VStack gap={2}>
            <TableSection title="Activity & audit" isEmpty={data.items.length === 0}>
              <AuditTable items={data.items} onShow={setShowing} />
            </TableSection>
            {data.total > PAGE_SIZE && (
              <Pagination page={page} totalItems={data.total} pageSize={PAGE_SIZE} onChange={setPage} label="Activity pages" />
            )}
          </VStack>
        )}
      </AdminQuery>
      {showing && <ValuesDialog tenantId={tenantId} item={showing} onClose={() => setShowing(null)} />}
    </VStack>
  );
}

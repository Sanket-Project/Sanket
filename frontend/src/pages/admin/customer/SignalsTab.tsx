import { useQuery } from "@tanstack/react-query";
import { VStack } from "@astryxdesign/core/Stack";
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from "@astryxdesign/core/Table";
import { adminApi, adminKeys, type SignalCount, type Signals } from "@/api/admin";
import { AdminQuery } from "@/components/admin/AdminQuery";
import { Figure } from "@/components/admin/Figure";
import { formatCount, formatUtcDateTime, NONE_YET } from "@/components/admin/format";
import { humanize } from "@/components/admin/labels";
import { LoadingState } from "@/components/ui/StateViews";
import { TableSection } from "./TableSection";

const SOURCE = "The workspace's own signal rows, read inside its workspace.";

/** Rows are signal types, columns are statuses; a missing pair is a true zero. */
function pivot(counts: SignalCount[]) {
  const types = [...new Set(counts.map((c) => c.signal_type))].sort();
  const statuses = [...new Set(counts.map((c) => c.status))].sort();
  const cell = new Map(counts.map((c) => [`${c.signal_type}\u0000${c.status}`, c.count]));
  return { types, statuses, count: (type: string, status: string) => cell.get(`${type}\u0000${status}`) ?? 0 };
}

function SignalTable({ counts }: { counts: SignalCount[] }) {
  const { types, statuses, count } = pivot(counts);
  return (
    <Table density="compact">
      <TableHeader>
        <TableRow>
          <TableHeaderCell>Signal type</TableHeaderCell>
          {statuses.map((s) => (
            <TableHeaderCell key={s}>{humanize(s)}</TableHeaderCell>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {types.map((type) => (
          <TableRow key={type}>
            <TableCell>{humanize(type)}</TableCell>
            {statuses.map((s) => (
              <TableCell key={s}>{formatCount(count(type, s))}</TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** How many demand signals the customer has recorded, of which kind, and how recently. */
export function SignalsTab({ tenantId }: { tenantId: string }) {
  const query = useQuery({
    queryKey: adminKeys.customerTab(tenantId, "signals"),
    queryFn: ({ signal }) => adminApi.customerSignals(tenantId, signal),
  });
  return (
    <AdminQuery<Signals> query={query} title="Signals" loading={<LoadingState variant="card" label="Loading signals" />}>
      {(data) => (
        <VStack gap={6}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Figure label="Signals recorded" value={formatCount(data.total)} unit="signals" window="All time" source={SOURCE} />
            <Figure
              label="Arrived lately"
              value={formatCount(data.last_30d)}
              unit="signals"
              window="Last 30 days, UTC"
              source={`${SOURCE} Counted by when each signal arrived.`}
            />
            <Figure
              label="Last arrival"
              value={data.last_arrival_at ? formatUtcDateTime(data.last_arrival_at) : NONE_YET}
              source={SOURCE}
            />
          </div>
          <TableSection title="Signals by type and status" isEmpty={data.by_type.length === 0}>
            <SignalTable counts={data.by_type} />
          </TableSection>
        </VStack>
      )}
    </AdminQuery>
  );
}

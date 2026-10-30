import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { locationsApi, type LocationPatch } from "@/api/locations";
import { invalidatePlanningData } from "@/api/planningKeys";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Select } from "@/components/ui/Select";
import { LoadingState, QueryBoundary } from "@/components/ui/StateViews";
import { DataTable, type Column } from "@/components/ui/Table";
import { getErrorMessage } from "@/utils/errors";

export const NetworkCard = () => {
  const qc = useQueryClient();
  const locations = useQuery({ queryKey: ["locations"], queryFn: locationsApi.list });
  const { data } = locations;
  const mutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: LocationPatch }) => locationsApi.update(id, patch),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["locations"] });
      await invalidatePlanningData(qc);
    },
  });
  const save = (id: string, patch: LocationPatch) => mutation.mutate({ id, patch });
  const warehouses = data?.locations.filter((l) => l.kind === "warehouse" && l.is_active) ?? [];
  type Location = NonNullable<typeof data>["locations"][number];
  const columns: Column<Location>[] = [
    { key: "name", header: "Name", rowHeader: true, priority: "primary", render: (loc) => loc.name },
    {
      key: "kind", header: "Kind", render: (loc) => (
        <Select aria-label={`Kind for ${loc.name}`} size="sm" value={loc.kind} disabled={mutation.isPending}
          onChange={(e) => save(loc.id, { kind: e.target.value as LocationPatch["kind"] })}>
          <option value="unconfirmed">Unconfirmed</option><option value="warehouse">Warehouse</option><option value="store">Store</option>
        </Select>
      ),
    },
    {
      key: "parent", header: "Supplied by", render: (loc) => (
        <Select aria-label={`Supplied by for ${loc.name}`} size="sm" value={loc.parent_location_id ?? ""} disabled={loc.kind !== "store" || mutation.isPending}
          onChange={(e) => save(loc.id, { parent_location_id: e.target.value || null })}>
          <option value="">Choose warehouse</option>
          {warehouses.filter((w) => w.id !== loc.id).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </Select>
      ),
    },
    {
      key: "lead", header: "Lead time (days)", render: (loc) => (
        <input key={`${loc.id}-${loc.lead_time_days_from_parent}`} type="number" min={0} max={365}
          aria-label={`Lead time for ${loc.name}`} className="focus-ring h-8 w-24 rounded-lg border border-line bg-surface px-2 text-sm text-content disabled:opacity-60"
          defaultValue={loc.lead_time_days_from_parent ?? ""} disabled={loc.kind !== "store" || mutation.isPending}
          onBlur={(e) => {
            if (!e.target.validity.valid) return;
            const value = e.target.value === "" ? null : Number(e.target.value);
            if (value !== loc.lead_time_days_from_parent) save(loc.id, { lead_time_days_from_parent: value });
          }} />
      ),
    },
    {
      key: "active", header: "Active", render: (loc) => (
        <input type="checkbox" aria-label={`Active for ${loc.name}`} checked={loc.is_active} disabled={mutation.isPending}
          onChange={(e) => save(loc.id, { is_active: e.target.checked })} />
      ),
    },
  ];

  return <Card title="Network" description="Confirm your warehouse, branches, and delivery lead times for advisory allocations and transfers.">
    {mutation.isError && <p role="alert" className="mb-3 text-sm text-rose-700 dark:text-rose-300">{getErrorMessage(mutation.error, "Location could not be saved")}</p>}
    <QueryBoundary query={locations} loading={<LoadingState variant="table" label="Loading locations" />} errorTitle="Locations could not be loaded" retryLabel="Retry locations">
      {(loaded) => <div className="space-y-4">
        {loaded.network.degraded && <p role="status" className="text-sm text-amber-700 dark:text-amber-300">
          Location split incomplete: {loaded.network.unassigned_share == null ? "Unknown" : Math.round(loaded.network.unassigned_share * 100)}% of sales have no location
        </p>}
        <div className="flex flex-wrap gap-2">
          {loaded.network.allocation_ready && <Badge variant="success">Allocation ready</Badge>}
          {loaded.network.transfers_ready && <Badge variant="success">Transfers ready</Badge>}
        </div>
        {loaded.network.missing.length > 0 && <ul className="space-y-1 text-sm text-content-muted list-disc pl-5">
          {loaded.network.missing.map((message) => <li key={message}>{message}</li>)}
        </ul>}
        <DataTable data={loaded.locations} columns={columns} rowKey={(loc) => loc.id} mobile="cards" caption="Network locations"
          empty="No locations yet. Import sales or stock with a location (store/branch) column." />
      </div>}
    </QueryBoundary>
  </Card>;
};

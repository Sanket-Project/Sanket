import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { locationsApi } from "@/api/locations";
import { Select } from "@/components/ui/Select";
import { Table, type Column } from "@/components/ui/Table";
import { LoadingState, QueryBoundary } from "@/components/ui/StateViews";

export function LocationForecastView({ skuId, runId }: { skuId: string; runId: string | undefined }) {
  const [location, setLocation] = useState("");
  const query = useQuery({ queryKey: ["location-forecast", skuId, runId], queryFn: () => locationsApi.forecast(skuId, runId) });
  return <QueryBoundary query={query} loading={<LoadingState variant="table" rows={3} label="Loading location forecast" />} errorTitle="Location forecast could not be loaded.">
    {(data) => {
      const weeks = Math.max(0, ...data.locations.map((l) => l.p50.length));
      const dates = data.locations[0]?.forecast_dates ?? [];
      type Loc = (typeof data.locations)[number];
      const columns: Column<Loc>[] = [
        { key: "name", header: "Location", rowHeader: true, render: (l) => l.name },
        ...Array.from({ length: weeks }, (_, i): Column<Loc> => ({
          key: `w${i}`, header: dates[i] ? format(parseISO(dates[i]), "d MMM yyyy") : `Week ${i + 1}`, align: "right",
          render: (l) => <span title={`Likely range ${l.p10[i].toLocaleString()} to ${l.p90[i].toLocaleString()} units`}><span aria-label={`${l.p50[i].toLocaleString()} expected units; uncertainty range ${l.p10[i].toLocaleString()} to ${l.p90[i].toLocaleString()} units`}>{l.p50[i].toLocaleString()} units</span><span className="sr-only">, range {l.p10[i].toLocaleString()} to {l.p90[i].toLocaleString()} units</span></span>,
        })),
      ];
      return <div className="space-y-3">
        {data.locations.length > 0 && <Select size="sm" className="w-56" aria-label="Forecast location" value={location} onChange={(e) => setLocation(e.target.value)}
          options={[{ value: "", label: "All locations" }, ...data.locations.map((l) => ({ value: l.code, label: l.name }))]} />}
        {data.degraded && <p className="text-sm text-amber-700 dark:text-amber-300" role="status">Location split incomplete: {data.unassigned_share == null ? "Unknown" : Math.round(data.unassigned_share * 100)}% of sales have no location</p>}
        {!data.locations.length ? <p className="t-body">{data.reason}</p>
          : <Table caption="Expected units per location and forecast week. Exact values include the uncertainty range." density="compact" rowKey={(l) => l.location_id}
              columns={columns} data={data.locations.filter((l) => !location || l.code === location)} />}
      </div>;
    }}
  </QueryBoundary>;
}

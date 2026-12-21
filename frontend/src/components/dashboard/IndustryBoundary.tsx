import type { ReactNode } from "react";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { ErrorState, LoadingState, QueryBoundary, UnavailableState } from "@/components/ui/StateViews";
import { ForecastChart } from "@/components/charts/ForecastChart";
import type { ForecastRow } from "@/types/api";

type BoundaryQuery<T> = Parameters<typeof QueryBoundary<T>>[0]["query"];

/** Keeps the page heading above the overview's loading and failed states. */
export function IndustryBoundary<T>({ query, title, children }: { query: BoundaryQuery<T>; title: string; children: (data: T) => ReactNode }) {
  if (query.data !== undefined) return <QueryBoundary query={query}>{children}</QueryBoundary>;
  return (
    <div className="space-y-6">
      <PageHeader title={title} />
      <QueryBoundary query={query} loading={<LoadingState variant="card" label="Loading overview" />} errorTitle="Industry overview unavailable" retryLabel="Retry overview">{children}</QueryBoundary>
    </div>
  );
}

interface ForecastProps {
  query: { data?: { rows: ForecastRow[] }; isLoading: boolean; isError: boolean; refetch: () => unknown };
  title: string;
  description: string;
  className?: string;
}

/** A failed run reads as a failure with a retry; only a real empty result reads as empty. */
export const IndustryForecast = ({ query, title, description, className }: ForecastProps) => {
  const rows = query.data?.rows ?? [];
  return (
    <Card className={className} title={title} description={description}>
      {rows.length > 0 ? <ForecastChart rows={rows} accent="var(--chart-forecast)" />
        : query.isLoading ? <LoadingState variant="chart" label="Loading forecast" />
        : query.isError ? <ErrorState title="Forecast unavailable" message="No demand figures have been inferred." onRetry={() => void query.refetch()} retryLabel="Retry forecast" />
        : <UnavailableState title="No forecast yet" reason="No forecast has been generated for this workspace yet." />}
    </Card>
  );
};

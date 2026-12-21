import { useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  adminApi,
  adminKeys,
  type ApiMetrics,
  type ApiWindow,
  type HealthComponent,
  type HealthReport,
} from "@/api/admin";
import { AdminQuery } from "@/components/admin/AdminQuery";
import { ComponentStatusWord } from "@/components/admin/ComponentStatus";
import { formatCount, formatUtcDate, formatUtcDateTime, formatUtcTime } from "@/components/admin/format";
import { AXIS_PROPS, ChartFrame, ChartLegend, ChartTooltip, GRID_PROPS, type TooltipSeries } from "@/components/charts/kit";
import { LoadingState } from "@/components/ui/StateViews";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { fillGaps, PERCENT, takeaway } from "./apiSpeed";

const WINDOW_OPTIONS: { value: ApiWindow; label: string }[] = [
  { value: "1h", label: "Last hour" },
  { value: "24h", label: "24 hours" },
  { value: "7d", label: "7 days" },
];

const P95_COLOR = "var(--chart-actual)";
const ERROR_COLOR = "var(--chart-category-2)";

function overallSentence(components: HealthComponent[]): string {
  const faults = components.filter((c) => c.status === "down" || c.status === "degraded").length;
  if (faults === 0) return "Everything is working.";
  return faults === 1 ? "1 part needs a look." : `${faults} parts need a look.`;
}

function ComponentRow({ component }: { component: HealthComponent }) {
  return (
    <li className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:gap-4">
      <div className="min-w-0 sm:w-48">
        <Text type="body" weight="semibold">{component.name}</Text>
      </div>
      <div className="sm:w-32">
        <ComponentStatusWord status={component.status} />
      </div>
      <div className="min-w-0 flex-1">
        <Text type="body">{component.reason}</Text>
      </div>
      <div className="flex gap-3 text-content-subtle sm:w-56 sm:justify-end">
        {component.latency_ms !== null && <Text type="supporting">{`${formatCount(component.latency_ms)} ms`}</Text>}
        <Text type="supporting">
          <time dateTime={component.checked_at}>{`Checked ${formatUtcTime(component.checked_at)}`}</time>
        </Text>
      </div>
    </li>
  );
}

const TOOLTIP_SERIES: TooltipSeries[] = [
  { key: "p95_ms", label: "95th percentile", kind: "actual", format: (v) => `${formatCount(Math.round(v))} ms` },
  { key: "error_pct", label: "Server errors", kind: "other", format: (v) => `${PERCENT.format(v)} %` },
];

function ApiChart({ metrics }: { metrics: ApiMetrics }) {
  const data = useMemo(() => fillGaps(metrics), [metrics]);
  const tick = (ms: number) => {
    const iso = new Date(ms).toISOString();
    return metrics.window === "7d" ? formatUtcDate(iso) : formatUtcTime(iso).replace(" UTC", "");
  };
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid {...GRID_PROPS} />
        <XAxis
          {...AXIS_PROPS}
          dataKey="start"
          type="number"
          scale="time"
          domain={["dataMin", "dataMax"]}
          tickFormatter={tick}
          minTickGap={24}
        />
        <YAxis {...AXIS_PROPS} yAxisId="ms" width={56} tickFormatter={(v: number) => `${formatCount(v)} ms`} />
        <YAxis
          {...AXIS_PROPS}
          yAxisId="pct"
          orientation="right"
          width={48}
          domain={[0, (max: number) => Math.max(1, Math.ceil(max))]}
          tickFormatter={(v: number) => `${PERCENT.format(v)} %`}
        />
        <Tooltip
          content={(props) => (
            <ChartTooltip
              {...(props as object)}
              series={TOOLTIP_SERIES}
              labelFormatter={(label) => formatUtcDateTime(new Date(Number(label)).toISOString())}
            />
          )}
        />
        <Line yAxisId="ms" dataKey="p95_ms" stroke={P95_COLOR} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
        <Line
          yAxisId="pct"
          dataKey="error_pct"
          stroke={ERROR_COLOR}
          strokeWidth={2}
          strokeDasharray="5 4"
          dot={false}
          connectNulls={false}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

function ApiSpeed() {
  const [span, setSpan] = useState<ApiWindow>("1h");
  const query = useQuery({
    queryKey: adminKeys.apiMetrics(span),
    queryFn: ({ signal }) => adminApi.apiMetrics(span, signal),
    placeholderData: keepPreviousData,
  });
  const controls = <SegmentedControl label="Time window" size="sm" value={span} onChange={setSpan} options={WINDOW_OPTIONS} />;
  return (
    <AdminQuery<ApiMetrics> query={query} title="API speed and errors" loading={<LoadingState variant="chart" label="Loading API speed" />}>
      {(metrics) => {
        const empty = metrics.points.length === 0;
        return (
          <ChartFrame
            title="API speed and errors"
            description="Estimated from latency buckets, all API instances"
            summary={<Text type="body">{takeaway(metrics)}</Text>}
            controls={controls}
            state={empty ? "empty" : "ready"}
            emptyTitle="Nothing to chart"
            emptyReason="Requests show here as they arrive."
            legend={
              <ChartLegend
                items={[
                  { label: "95th percentile response time (ms)", color: P95_COLOR, style: "solid" },
                  { label: "Server errors (% of requests)", color: ERROR_COLOR, style: "dashed" },
                ]}
              />
            }
          >
            <ApiChart metrics={metrics} />
          </ChartFrame>
        );
      }}
    </AdminQuery>
  );
}

export function AdminHealthPage() {
  const query = useQuery({ queryKey: adminKeys.health, queryFn: ({ signal }) => adminApi.health(signal) });
  return (
    <VStack gap={4}>
      <HStack gap={2} justify="between" align="center" wrap="wrap">
        <Heading level={1} className="t-page">System health</Heading>
        <Button
          label={query.isFetching ? "Checking" : "Check again"}
          size="sm"
          isDisabled={query.isFetching}
          onClick={() => void query.refetch()}
        />
      </HStack>
      <AdminQuery<HealthReport>
        query={query}
        title="System health"
        loading={<LoadingState variant="card" label="Checking every component" />}
      >
        {(report) => (
          <VStack gap={2}>
            <Text type="large" weight="semibold">{overallSentence(report.components)}</Text>
            <ul aria-label="Components" className="divide-y divide-line rounded-lg border border-line px-4">
              {report.components.map((c) => (
                <ComponentRow key={c.key} component={c} />
              ))}
            </ul>
          </VStack>
        )}
      </AdminQuery>
      <ApiSpeed />
    </VStack>
  );
}

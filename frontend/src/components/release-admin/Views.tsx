import { useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { Selector } from "@astryxdesign/core/Selector";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import type { EvaluationReport, ReleaseAudit, ReleaseCandidate, ReleaseJob, ReleaseJobKind, ReleaseLineage, ReleaseModels, ReleaseOverview } from "@/api/releaseAdmin";
import { INDUSTRY_THEME } from "@/utils/colors";
import { DataRows, Facts, Identifier, ReleasePanel, Status } from "./Presentation";
import { displayCode, displayCoverage, displayDate, displayNumber, displayWindow } from "./format";

function ModelVersion({ version }: { version?: string | null }) {
  return version ? <Identifier value={version} /> : <Text>Native fallback</Text>;
}

export function OverviewView({ data, openJobs }: { data: ReleaseOverview; openJobs: () => void }) {
  return (
    <VStack gap={4}>
      <VStack className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
        <ReleasePanel title="Current release" description={`Observed ${displayDate(data.observed_at) ?? "at an unavailable time"}`}>
          <Facts items={[
            ["Environment", displayCode(data.environment)],
            ["Build", <Identifier value={data.build_version} />],
            ["Workspace", <Identifier value={data.scope.tenant_id} />],
            ["Industry", INDUSTRY_THEME[data.scope.industry]?.display ?? data.scope.industry],
            ["Active model", <ModelVersion version={data.active_version} />],
            ["Serving horizon", displayNumber(data.serving_horizon_weeks, "weeks")],
            ["Configured fallback", data.fallback],
          ]} />
        </ReleasePanel>
        <ReleasePanel title="History and availability" description="Recorded in this workspace and industry over the last 156 weeks">
          <Facts items={[
            ["First recorded sale", displayDate(data.freshness.history_start)],
            ["Latest recorded sale", displayDate(data.freshness.history_through)],
            ["SKUs with sales", displayNumber(data.freshness.sku_count)],
            ["Sales rows", displayNumber(data.freshness.history_rows)],
            ["Rows with stock availability", displayNumber(data.freshness.availability_rows)],
          ]} />
        </ReleasePanel>
      </VStack>
      <ReleasePanel title="Service health">
        {data.services.some((item) => item.name === "Release worker" && item.status !== "ready") && (
          <Text as="p" role="note" color="secondary">
            The release worker is not running, so training and evaluation jobs wait in the queue. Forecasts are not affected.
          </Text>
        )}
        <DataRows label="Service observations" headers={["Service", "Status", "Observation time", "Scope"]} empty="Service observations are unavailable."
          rows={data.services.map((item) => ({ id: item.name, cells: [item.name, <Status value={item.status} />, displayDate(item.observed_at), displayCode(item.scope)] }))} />
      </ReleasePanel>
      <ReleasePanel title="Release jobs" description="This workspace and industry" action={<Button label="Inspect jobs" onClick={openJobs} />}>
        <Facts items={[
          ["Queued", displayNumber(data.queue.queued)], ["Running", displayNumber(data.queue.running)],
          ["Failures in the last 7 days", displayNumber(data.queue.failed)],
        ]} />
      </ReleasePanel>
    </VStack>
  );
}

function Evaluation({ report }: { report: EvaluationReport | null }) {
  if (!report) return <Text as="p" color="secondary">Evaluation evidence is unavailable.</Text>;
  const { baseline, calibrated, cost_assumptions: costs } = report;
  const costUnit = costs?.currency ?? costs?.unit;
  const metrics = [
    ["Matched observations", displayNumber(baseline?.rows), displayNumber(calibrated?.rows)],
    ["Empirical coverage", displayCoverage(baseline?.coverage), displayCoverage(calibrated?.coverage)],
    ["Pinball loss (units)", displayNumber(baseline?.pinball), displayNumber(calibrated?.pinball)],
    ["Simulated inventory cost per SKU-week", displayNumber(baseline?.inventory_cost, costUnit), displayNumber(calibrated?.inventory_cost, costUnit)],
    ["Simulated holding cost", displayNumber(baseline?.holding_cost, costUnit), displayNumber(calibrated?.holding_cost, costUnit)],
    ["Simulated stockout cost", displayNumber(baseline?.stockout_cost, costUnit), displayNumber(calibrated?.stockout_cost, costUnit)],
  ];
  return (
    <VStack gap={4} className="min-w-0">
      <Facts items={[
        ["Evaluation status", <Status value={report.status} />],
        ["Promotion gate", <Status value={report.promotable == null ? null : report.promotable ? "passed" : "failed"} />],
        ["Cohort size", displayNumber(report.cohort_size, "SKUs")],
        ["Nominal coverage", displayCoverage(report.nominal_coverage)],
        ...Object.entries(report.windows ?? {}).map(([name, value]): [string, string | null] => [`${displayCode(name)} window`, displayWindow(value)]),
        ...Object.entries(report.checkpoints ?? {}).map(([name, revision]): [string, typeof revision] => [`${displayCode(name)} checkpoint`, revision]),
      ]} />
      <DataRows label="Matched evaluation results" headers={["Evaluation metric", "Native forecast", "Calibrated forecast"]} empty="Evaluation metrics are unavailable."
        rows={metrics.map(([label, native, adjusted]) => ({ id: label!, cells: [label, native, adjusted] }))} />
      {costs && (
        <VStack gap={2}>
          <Heading level={3}>Inventory simulation assumptions</Heading>
          <Facts items={[
            ["Currency or scenario unit", costUnit], ["Holding per unit per week", displayNumber(costs.holding_per_unit_week, costUnit)],
            ["Stockout per unit", displayNumber(costs.stockout_per_unit, costUnit)],
            ["Lead time", displayNumber(costs.lead_time_weeks, "weeks")], ["Opening stock", displayNumber(costs.opening_stock, "units")],
          ]} />
        </VStack>
      )}
      <DataRows label="Promotion gate requirements" headers={["Requirement", "Result", "Evidence"]} empty="Individual gate results are unavailable."
        rows={(report.gate ?? []).map((gate) => ({ id: gate.requirement, cells: [gate.requirement, <Status value={gate.passed == null ? null : gate.passed ? "passed" : "failed"} />, gate.detail] }))} />
    </VStack>
  );
}

function candidateBlocked(candidate: ReleaseCandidate, activeVersion: string | null, servingHorizon?: number | null) {
  if (candidate.kind !== "train" || !candidate.version) return "This run has no signed candidate.";
  if (candidate.version === activeVersion) return "This candidate is active.";
  if (servingHorizon != null && (candidate.horizon_weeks == null || candidate.horizon_weeks < servingHorizon)) return `Promotion requires at least ${servingHorizon} weeks of evaluated forecasts.`;
  if (candidate.report?.promotable !== true) return "This candidate did not pass the evaluation gate.";
  return null;
}

export function ModelsView({ data, owner, promote, rollback }: {
  data: ReleaseModels; owner: boolean; promote: (version: string) => void; rollback: () => void;
}) {
  const [selected, setSelected] = useState<string>();
  const candidate = data.candidates.find((item) => item.id === selected) ?? data.candidates[0];
  const blocked = candidate && candidateBlocked(candidate, data.active_version, data.serving_horizon_weeks);
  const promotableVersion = owner && !blocked ? candidate?.version : null;
  return (
    <VStack gap={4}>
      <ReleasePanel title="Serving selection" action={owner && data.active_version ? <Button label="Roll back" onClick={rollback} /> : undefined}>
        <Facts items={[
          ["Active model", <ModelVersion version={data.active_version} />],
          ["Previous model", data.previous_version ? <Identifier value={data.previous_version} /> : "No previous artifact"],
          ["Serving horizon", displayNumber(data.serving_horizon_weeks, "weeks")],
        ]} />
      </ReleasePanel>
      <ReleasePanel title="Tenant evaluation" description="Evidence for this workspace and industry">
        {candidate ? (
          <VStack gap={4} className="min-w-0">
            {data.candidates.length > 1 && <Selector label="Candidate or evaluation" value={candidate.id} onChange={setSelected} width="100%"
              options={data.candidates.map((item) => ({ value: item.id, label: `${item.version ? "Candidate" : "Evaluation"} · ${displayDate(item.created_at) ?? "Date unavailable"}`, description: item.version ?? item.id }))} />}
            <Facts items={[
              ["Artifact version", candidate.version ? <Identifier value={candidate.version} /> : "No signed artifact"],
              ["Evaluated job", <Identifier value={candidate.id} />], ["Evidence recorded", displayDate(candidate.created_at)],
              ["Trained through", displayDate(candidate.trained_through)], ["Horizon", displayNumber(candidate.horizon_weeks, "weeks")],
            ]} />
            <Evaluation report={candidate.report} />
            {blocked && <Text as="p" color="secondary">{blocked}</Text>}
            {promotableVersion && <HStack><Button label="Promote candidate" variant="primary" onClick={() => promote(promotableVersion)} /></HStack>}
          </VStack>
        ) : <Text as="p" color="secondary">No evaluation evidence has been recorded for this workspace and industry.</Text>}
      </ReleasePanel>
    </VStack>
  );
}

export function JobsView({ jobs, queue, retry }: { jobs: ReleaseJob[]; queue: (kind: ReleaseJobKind) => void; retry: (job: ReleaseJob) => void }) {
  return (
    <ReleasePanel title="Training and evaluation jobs" description="Recent jobs for this workspace and industry"
      action={<HStack gap={2} wrap="wrap"><Button label="Queue training" variant="primary" onClick={() => queue("train")} /><Button label="Queue evaluation" onClick={() => queue("evaluate")} /></HStack>}>
      <DataRows label="Recent training and evaluation jobs" headers={["Job", "Status", "Attempt", "Horizon", "Updated", "Failure", "Action"]} empty="No jobs have been recorded for this workspace and industry."
        rows={jobs.map((job) => ({ id: job.id, cells: [
          <VStack gap={0.5}><Text>{job.kind === "train" ? "Training" : "Evaluation"}</Text><Identifier value={job.id} /></VStack>,
          <Status value={job.status} />, displayNumber(job.attempt), displayNumber(job.horizon_weeks, "weeks"), displayDate(job.updated_at),
          displayCode(job.error_code) ?? "—",
          (job.retry_eligible ?? ["queued", "failed"].includes(job.status)) ? <Button label="Retry job" size="sm" onClick={() => retry(job)} /> : "—",
        ] }))} />
    </ReleasePanel>
  );
}

export function LineageView({ data }: { data: ReleaseLineage }) {
  const [linkedRun, setLinkedRun] = useState<string | null>(null);
  const found = data.forecasts.find((run) => run.id === linkedRun);
  const visibleRuns = found ? [found] : data.forecasts;
  return (
    <VStack gap={4}>
      <ReleasePanel title="Recommendations" description="Forecast run linked to each replenishment decision">
        <DataRows label="Recommendations and their forecast runs" headers={["Recommendation", "Recorded", "Status", "Forecast run"]} empty="No recommendations have been recorded."
          rows={data.recommendations.map((row) => ({ id: row.id, cells: [<Identifier value={row.id} />, displayDate(row.created_at), <Status value={row.status} />,
            row.forecast_run_id && data.forecasts.some((run) => run.id === row.forecast_run_id)
              ? <Button label={row.forecast_run_id} size="sm" variant="ghost" onClick={() => setLinkedRun(row.forecast_run_id)} />
              : <Identifier value={row.forecast_run_id} />] }))} />
      </ReleasePanel>
      <ReleasePanel title="Forecast runs" description={found ? `Showing the run for the selected recommendation` : "Saved model provenance for this workspace and industry"}
        action={found ? <Button label="Show all runs" onClick={() => setLinkedRun(null)} /> : undefined}>
        <DataRows label="Saved forecast run lineage" headers={["Forecast run", "Recorded", "Model source", "Artifact version", "Checkpoint", "Horizon", "Validation"]} empty="No forecast lineage has been recorded."
          rows={visibleRuns.map((run) => ({ id: run.id, cells: [<Identifier value={run.id} />, displayDate(run.created_at), displayCode(run.source), <Identifier value={run.artifact_version} />,
            <Identifier value={run.checkpoint_revision} />, displayNumber(run.horizon_weeks, "weeks"), displayCode(run.validation_status)] }))} />
      </ReleasePanel>
    </VStack>
  );
}

export function AuditsView({ audits }: { audits: ReleaseAudit[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  const audit = audits.find((row) => row.id === selected);
  const result = audit?.report;
  const costRows = result?.currencies.flatMap(({ currency, baseline, sanket }) => [
    { id: `${currency}-inventory`, cells: [currency, "Average inventory value", displayNumber(baseline.average_inventory_value, currency), displayNumber(sanket.average_inventory_value, currency)] },
    { id: `${currency}-holding`, cells: [currency, "Holding cost", displayNumber(baseline.holding_cost, currency), displayNumber(sanket.holding_cost, currency)] },
    { id: `${currency}-stockout`, cells: [currency, "Stockout cost", displayNumber(baseline.stockout_cost, currency), displayNumber(sanket.stockout_cost, currency)] },
  ]) ?? [];
  return (
    <VStack gap={4}>
      <ReleasePanel title="Working Capital Audit activity" description="Recent upload metadata and simulated results">
        <DataRows label="CSV audit activity" headers={["Audit", "Started and completed", "Status", "File size", "Parsed rows", "SKUs", "Elapsed time", "Failure", "Result"]} empty="No CSV audit activity has been recorded."
          rows={audits.map((row) => ({ id: row.id, cells: [<VStack gap={0.5}><Identifier value={row.id} />{row.actor_id && <Text type="supporting">By {row.actor_id}</Text>}</VStack>,
            <VStack gap={0.5}><Text>{displayDate(row.created_at) ?? "Unavailable"}</Text>{row.completed_at && <Text type="supporting">{displayDate(row.completed_at)}</Text>}</VStack>,
            <Status value={row.status} />, displayNumber(row.upload_bytes, "bytes"), displayNumber(row.row_count), displayNumber(row.sku_count), displayNumber(row.elapsed_ms, "ms"),
            displayCode(row.error_code) ?? "—", row.report ? <Button label="View simulation" size="sm" onClick={() => setSelected(row.id)} /> : "—"] }))} />
      </ReleasePanel>
      {result && (
        <ReleasePanel title="Working Capital Audit simulation" description="Modeled from recorded sales for both order policies">
          <Facts items={[
            ["Audit", <Identifier value={audit.id} />], ["First week", displayDate(result.first_week)], ["Last week", displayDate(result.last_week)],
            ["Forecast model", displayCode(result.forecast_model)], ["Comparison", "CSV orders and Sanket forecast orders"],
            ["Opening pipeline", displayCode(result.assumptions.opening_pipeline)], ["Lead time rounding", displayCode(result.assumptions.lead_time_rounding)],
            ["Holding cost rate", displayCoverage(result.assumptions.holding_cost_rate)], ["Sanket order review", displayNumber(result.assumptions.review_period_days, "days")],
          ]} />
          <DataRows label="Simulated inventory service" headers={["Metric", "CSV orders", "Sanket forecast orders"]} empty="Service measures are unavailable." rows={[
            { id: "unmet", cells: ["Unmet units", displayNumber(result.baseline.unmet_units), displayNumber(result.sanket.unmet_units)] },
            { id: "stockouts", cells: ["SKU-weeks with a stockout", displayNumber(result.baseline.stockout_weeks), displayNumber(result.sanket.stockout_weeks)] },
            { id: "fill-rate", cells: ["Fill rate", displayNumber(result.baseline.fill_rate_pct, "%"), displayNumber(result.sanket.fill_rate_pct, "%")] },
          ]} />
          <DataRows label="Simulated inventory economics" headers={["Currency", "Metric", "CSV orders", "Sanket forecast orders"]} empty="Financial results are unavailable." rows={costRows} />
        </ReleasePanel>
      )}
    </VStack>
  );
}

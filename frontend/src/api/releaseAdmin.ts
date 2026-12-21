import type { IndustryCode } from "@/types/api";
import { apiClient } from "./client";
import type { WorkingCapitalAuditResult } from "./roi";

type Maybe<T> = T | null;

export interface ReleaseOverview {
  environment: Maybe<string>;
  build_version: Maybe<string>;
  observed_at: string;
  scope: { tenant_id: string; industry: IndustryCode };
  services: { name: string; status: string; observed_at: Maybe<string>; scope: string }[];
  queue: { queued: Maybe<number>; running: Maybe<number>; failed: Maybe<number> };
  freshness: { history_start?: Maybe<string>; history_through: Maybe<string>; sku_count: Maybe<number>; availability_rows: Maybe<number>; history_rows: Maybe<number> };
  active_version: Maybe<string>;
  previous_version: Maybe<string>;
  fallback: Maybe<string>;
  serving_horizon_weeks?: Maybe<number>;
}

interface Metrics {
  rows?: Maybe<number>;
  coverage?: Maybe<number>;
  pinball?: Maybe<number>;
  inventory_cost?: Maybe<number>;
  holding_cost?: Maybe<number>;
  stockout_cost?: Maybe<number>;
}

export interface EvaluationReport {
  promotable?: Maybe<boolean>;
  status?: Maybe<string>;
  checkpoints?: Maybe<Record<string, string>>;
  windows?: Maybe<Record<string, string | string[] | { start?: string; end?: string }>>;
  cohort_size?: Maybe<number>;
  horizon_weeks?: Maybe<number>;
  nominal_coverage?: Maybe<number>;
  baseline?: Maybe<Metrics>;
  calibrated?: Maybe<Metrics>;
  gate?: Maybe<{ requirement: string; passed: Maybe<boolean>; detail: Maybe<string> }[]>;
  cost_assumptions?: Maybe<{
    currency?: Maybe<string>;
    unit?: Maybe<string>;
    holding_per_unit_week?: Maybe<number>;
    stockout_per_unit?: Maybe<number>;
    lead_time_weeks?: Maybe<number>;
    opening_stock?: Maybe<number>;
  }>;
}

export interface ReleaseCandidate {
  id: string;
  kind: ReleaseJobKind;
  version: Maybe<string>;
  created_at: string;
  horizon_weeks: Maybe<number>;
  trained_through: Maybe<string>;
  report: Maybe<EvaluationReport>;
}

export interface ReleaseModels {
  active_version: Maybe<string>;
  previous_version: Maybe<string>;
  candidates: ReleaseCandidate[];
  serving_horizon_weeks?: Maybe<number>;
}

export type ReleaseJobKind = "train" | "evaluate";

export interface ReleaseJob {
  id: string;
  kind: ReleaseJobKind;
  status: string;
  created_at: string;
  updated_at: string;
  attempt: number;
  horizon_weeks: number;
  error_code: Maybe<string>;
  artifact_version: Maybe<string>;
  retry_eligible?: boolean;
  report: Maybe<EvaluationReport>;
}

export interface ReleaseLineage {
  forecasts: { id: string; created_at: string; source: Maybe<string>; artifact_version: Maybe<string>; checkpoint_revision?: Maybe<string>; horizon_weeks: Maybe<number>; validation_status: Maybe<string> }[];
  recommendations: { id: string; created_at: string; forecast_run_id: Maybe<string>; status: string }[];
}

export interface ReleaseAudit {
  id: string;
  actor_id?: Maybe<string>;
  created_at: string;
  completed_at?: Maybe<string>;
  status: string;
  error_code: Maybe<string>;
  upload_bytes: Maybe<number>;
  elapsed_ms: Maybe<number>;
  row_count: Maybe<number>;
  sku_count: Maybe<number>;
  report: Maybe<Omit<WorkingCapitalAuditResult, "warnings">>;
}

export type ReleaseReason = "new_evidence" | "scheduled_review" | "recover_interrupted" | "recover_failure" |
  "performance_regression" | "incident_recovery" | "model_validation" | "operator_request";

interface Command { idempotency_key: string; reason: ReleaseReason }
interface ModelCommand extends Command { expected_active_version: Maybe<string> }

const read = <T>(resource: string, signal?: AbortSignal) =>
  apiClient.get<T>(`/release-admin/${resource}`, { signal }).then((response) => response.data);

const write = (resource: string, command: Command) =>
  apiClient.post(`/release-admin/${resource}`, command).then(() => undefined);

export const releaseAdminApi = {
  overview: (signal?: AbortSignal) => read<ReleaseOverview>("overview", signal),
  models: (signal?: AbortSignal) => read<ReleaseModels>("models", signal),
  jobs: (signal?: AbortSignal) => read<{ jobs: ReleaseJob[]; serving_horizon_weeks?: Maybe<number> }>("jobs", signal),
  lineage: (signal?: AbortSignal) => read<ReleaseLineage>("lineage", signal),
  audits: (signal?: AbortSignal) => read<{ audits: ReleaseAudit[] }>("audits", signal),
  queue: (command: Command & { kind: ReleaseJobKind; horizon_weeks: number }) => write("jobs", command),
  retry: (id: string, command: Command) => write(`jobs/${encodeURIComponent(id)}/retry`, command),
  promote: (command: ModelCommand & { version: string }) => write("promote", command),
  rollback: (command: ModelCommand) => write("rollback", command),
};

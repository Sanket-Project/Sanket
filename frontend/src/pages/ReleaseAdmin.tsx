import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Heading } from "@astryxdesign/core/Heading";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";
import { NumberInput } from "@astryxdesign/core/NumberInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Spinner } from "@astryxdesign/core/Spinner";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Text } from "@astryxdesign/core/Text";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import "@astryxdesign/theme-neutral/theme.css";

import { releaseAdminApi, type ReleaseJobKind, type ReleaseReason } from "@/api/releaseAdmin";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { Facts, Identifier, ReleasePanel } from "@/components/release-admin/Presentation";
import { AuditsView, JobsView, LineageView, ModelsView, OverviewView } from "@/components/release-admin/Views";
import { RELEASE_ADMIN_ROLES } from "@/config/navigation";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { useAuthStore } from "@/stores/auth";
import { useTheme } from "@/stores/theme";
import type { IndustryCode } from "@/types/api";
import { INDUSTRY_THEME } from "@/utils/colors";

const views = { overview: "Overview", models: "Models", jobs: "Jobs", lineage: "Lineage", audits: "CSV audits" } as const;
type View = keyof typeof views;
type ScopeKey = readonly ["release-admin", string | null, IndustryCode];
type Intent =
  | { action: "queue"; kind: ReleaseJobKind; suggestedHorizon: number }
  | { action: "retry"; id: string }
  | { action: "promote"; version: string; expected: string | null }
  | { action: "rollback"; expected: string | null; previous: string | null };

const reasons = {
  new_evidence: "New evidence",
  scheduled_review: "Scheduled review",
  recover_interrupted: "Recover an interrupted job",
  recover_failure: "Recover a failed job",
  performance_regression: "Performance regression",
  incident_recovery: "Incident recovery",
  model_validation: "Model validation",
  operator_request: "Operator request",
} satisfies Record<ReleaseReason, string>;
const reasonOptions = Object.entries(reasons).map(([value, label]) => ({ value, label }));

const workspaceTokens = {
  "--color-background-body": "var(--canvas)",
  "--color-background-card": "var(--surface)",
  "--color-background-surface": "var(--surface)",
  "--color-background-muted": "var(--surface-2)",
  "--color-text-primary": "var(--text)",
  "--color-text-secondary": "var(--text-muted)",
  "--color-accent": "var(--accent)",
  "--color-on-accent": "var(--accent-fg)",
  "--color-border": "var(--border)",
  "--color-border-emphasized": "var(--border-strong)",
  "--font-family-body": '"DM Sans", sans-serif',
  "--font-family-heading": '"DM Sans", sans-serif',
  "--font-family-code": '"DM Mono", monospace',
  "--radius-container": "var(--radius)",
  "--radius-element": "var(--radius-sm)",
} as CSSProperties;

function isView(view: string | null): view is View {
  return view !== null && Object.hasOwn(views, view);
}

function isForbidden(error: unknown) {
  return isAxiosError(error) && error.response?.status === 403;
}

function Denied() {
  return (
    <ReleasePanel title="Release admin access required">
      <Text as="p" color="secondary">A workspace owner or admin can open this page.</Text>
    </ReleasePanel>
  );
}

function ReleaseRead<T>({ scope, view, read, children }: {
  scope: ScopeKey; view: View; read: (signal: AbortSignal) => Promise<T>; children: (data: T) => ReactNode;
}) {
  const query = useQuery({
    queryKey: [...scope, view], queryFn: ({ signal }) => read(signal), retry: false,
    refetchInterval: view === "overview" || view === "jobs" ? 15_000 : false,
  });
  if (isForbidden(query.error)) return <Denied />;
  if (query.isPending) return <Spinner label={`Loading ${views[view].toLowerCase()}`} />;
  if (query.data === undefined) {
    return (
      <ReleasePanel title={`${views[view]} unavailable`} action={<Button label="Try again" onClick={() => void query.refetch()} />}>
        <Text as="p" color="secondary">The server could not load this workspace’s data.</Text>
      </ReleasePanel>
    );
  }
  return (
    <VStack gap={4} className="min-w-0">
      {query.isError && <VStack role="status"><Text color="secondary">Showing the last successful observation. Refresh failed.</Text></VStack>}
      {children(query.data)}
    </VStack>
  );
}

function defaultReason(intent: Intent): ReleaseReason {
  switch (intent.action) {
    case "promote": return "model_validation";
    case "rollback": return "performance_regression";
    case "retry": return "recover_failure";
    case "queue": return intent.kind === "train" ? "new_evidence" : "scheduled_review";
  }
}

function intentTitle(intent: Intent) {
  switch (intent.action) {
    case "queue": return intent.kind === "train" ? "Queue model training" : "Queue model evaluation";
    case "retry": return "Retry release job";
    case "promote": return "Promote signed candidate";
    case "rollback": return "Roll back active model";
  }
}

async function submit(intent: Intent, idempotency_key: string, reason: ReleaseReason, horizon_weeks: number) {
  const command = { idempotency_key, reason };
  switch (intent.action) {
    case "queue": return releaseAdminApi.queue({ ...command, kind: intent.kind, horizon_weeks });
    case "retry": return releaseAdminApi.retry(intent.id, command);
    case "promote": return releaseAdminApi.promote({ ...command, version: intent.version, expected_active_version: intent.expected });
    case "rollback": return releaseAdminApi.rollback({ ...command, expected_active_version: intent.expected });
  }
}

function commandError(error: unknown) {
  if (isForbidden(error)) return "Your workspace role cannot perform this action.";
  if (isAxiosError(error) && error.response?.status === 409) return "The workspace state changed or the action is ineligible. Close this dialog and review the latest status.";
  return "The request could not be confirmed. Retry to check or submit the same request.";
}

function CommandDialog({ intent, onClose, run }: {
  intent: Intent; onClose: () => void; run: (intent: Intent, reason: ReleaseReason, horizon: number) => Promise<void>;
}) {
  const [reason, setReason] = useState<ReleaseReason>(() => defaultReason(intent));
  const [horizon, setHorizon] = useState(() => intent.action === "queue" ? intent.suggestedHorizon : 26);
  const command = useMutation({ mutationFn: () => run(intent, reason, horizon), retry: false });
  const close = () => { if (!command.isPending) onClose(); };
  const invalidHorizon = intent.action === "queue" && !Number.isInteger(horizon);

  return (
    <Dialog isOpen onOpenChange={(open) => { if (!open) close(); }} purpose="form">
      <DialogHeader title={intentTitle(intent)} />
      <VStack gap={4}>
        {intent.action === "queue" && (
          <>
            <Text as="p">{intent.kind === "train" ? "Training creates a signed candidate if it passes evaluation." : "Evaluation records evidence for this workspace and industry."}</Text>
            <NumberInput label="Horizon (weeks)" value={horizon} onChange={setHorizon} min={2} max={26} isDisabled={command.isPending} width="100%" />
          </>
        )}
        {intent.action === "retry" && <Facts items={[["Job", <Identifier value={intent.id} />]]} />}
        {(intent.action === "promote" || intent.action === "rollback") && (
          <>
            <Facts items={[
              ["Current model", intent.expected ? <Identifier value={intent.expected} /> : "Native fallback"],
              ["Requested model", intent.action === "promote" ? <Identifier value={intent.version} /> : intent.previous ? <Identifier value={intent.previous} /> : "Native fallback"],
            ]} />
            {intent.action === "rollback" && <Text as="p" color="secondary">Chronos‑2 will serve if the previous artifact is unavailable or ineligible.</Text>}
          </>
        )}
        <Selector label="Reason" value={reason} onChange={(value) => { if (Object.hasOwn(reasons, value)) setReason(value as ReleaseReason); }}
          options={reasonOptions} isDisabled={command.isPending} isRequired width="100%" />
        {command.isError && <VStack role="alert"><Text>{commandError(command.error)}</Text></VStack>}
        <HStack gap={2} hAlign="end" wrap="wrap">
          <Button label="Cancel" onClick={close} isDisabled={command.isPending} />
          <Button label={command.isPending ? "Submitting" : "Confirm"} variant={intent.action === "rollback" ? "destructive" : "primary"}
            isDisabled={command.isPending || invalidHorizon} onClick={() => command.mutate()} />
        </HStack>
      </VStack>
    </Dialog>
  );
}

function Console({ scope, owner }: { scope: ScopeKey; owner: boolean }) {
  const [params, setParams] = useSearchParams();
  const requested = params.get("view");
  const view = isView(requested) ? requested : "overview";
  const [intent, setIntent] = useState<Intent | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const client = useQueryClient();
  const commandKeys = useRef(new Map<string, string>());

  function openView(next: string) {
    if (!isView(next)) return;
    setParams((current) => {
      const updated = new URLSearchParams(current);
      if (next === "overview") updated.delete("view");
      else updated.set("view", next);
      return updated;
    });
  }

  async function run(target: Intent, reason: ReleaseReason, horizon: number) {
    const payloadKey = JSON.stringify(target.action === "queue" ? [target.action, target.kind, reason, horizon] : [target, reason]);
    const requestKey = commandKeys.current.get(payloadKey) ?? crypto.randomUUID();
    commandKeys.current.set(payloadKey, requestKey);
    setNotice(null);
    try {
      await submit(target, requestKey, reason, horizon);
    } finally {
      await client.invalidateQueries({ queryKey: scope });
    }
    commandKeys.current.delete(payloadKey);
    setIntent(null);
    setNotice(target.action === "queue" || target.action === "retry" ? "Release job queued." : "Serving selection updated.");
  }

  return (
    <VStack gap={5} className="min-w-0">
      <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
        <VStack gap={0.5}>
          <Heading level={2} className="t-section">Model releases</Heading>
          <Text as="p" color="secondary">{INDUSTRY_THEME[scope[2]].display}</Text>
        </VStack>
        <Button label="Refresh" onClick={() => void client.invalidateQueries({ queryKey: scope })} />
      </HStack>
      <TabList role="tablist" aria-label="Release administration" value={view} onChange={openView} hasDivider>
        {Object.entries(views).map(([key, label]) => <Tab key={key} value={key} label={label} panelId={`release-view-${key}`} />)}
      </TabList>
      {notice && <VStack role="status"><Text>{notice}</Text></VStack>}
      <VStack as="section" role="tabpanel" aria-label={views[view]} id={`release-view-${view}`} className="min-w-0" key={view}>
        {view === "overview" && <ReleaseRead scope={scope} view={view} read={releaseAdminApi.overview}>{(data) => <OverviewView data={data} openJobs={() => openView("jobs")} />}</ReleaseRead>}
        {view === "models" && <ReleaseRead scope={scope} view={view} read={releaseAdminApi.models}>{(data) => <ModelsView data={data} owner={owner}
          promote={(version) => setIntent({ action: "promote", version, expected: data.active_version })}
          rollback={() => setIntent({ action: "rollback", expected: data.active_version, previous: data.previous_version })} />}</ReleaseRead>}
        {view === "jobs" && <ReleaseRead scope={scope} view={view} read={releaseAdminApi.jobs}>{({ jobs, serving_horizon_weeks }) => <JobsView jobs={jobs}
          queue={(kind) => setIntent({ action: "queue", kind, suggestedHorizon: Math.min(26, Math.max(2, serving_horizon_weeks ?? 26)) })}
          retry={(job) => setIntent({ action: "retry", id: job.id })} />}</ReleaseRead>}
        {view === "lineage" && <ReleaseRead scope={scope} view={view} read={releaseAdminApi.lineage}>{(data) => <LineageView data={data} />}</ReleaseRead>}
        {view === "audits" && <ReleaseRead scope={scope} view={view} read={releaseAdminApi.audits}>{({ audits }) => <AuditsView audits={audits} />}</ReleaseRead>}
      </VStack>
      {intent && <CommandDialog intent={intent} onClose={() => setIntent(null)} run={run} />}
    </VStack>
  );
}

/**
 * The release console, shown in Settings > Administration (the old /workspace/admin page
 * redirects there). Settings supplies the page heading; access is still checked here and,
 * authoritatively, by the server (owner or admin; promote and roll back are owner-only).
 */
export function ReleaseAdminConsole() {
  const tenant = useAuthStore((state) => state.tenantId);
  const role = useAuthStore((state) => state.role);
  const industry = useWorkspaceIndustry();
  const dark = useTheme((state) => state.dark);
  return (
    <Theme theme={neutralTheme} mode={dark ? "dark" : "light"}>
      <VStack style={workspaceTokens} className="min-w-0">
        <Layout height="auto" contentWidth="100%" content={
          <LayoutContent padding={0}>
            <RoleGuard roles={RELEASE_ADMIN_ROLES} fallback={<Denied />}>
              <Console key={`${tenant}:${industry}:${role}`} scope={["release-admin", tenant, industry]} owner={role === "owner"} />
            </RoleGuard>
          </LayoutContent>
        } />
      </VStack>
    </Theme>
  );
}

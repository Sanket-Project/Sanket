import type { ReactNode } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { adminApi, adminKeys, type Overview } from "@/api/admin";
import { AdminQuery } from "@/components/admin/AdminQuery";
import { ComponentStatusWord } from "@/components/admin/ComponentStatus";
import { Figure, ObservedAt } from "@/components/admin/Figure";
import { COMPONENT_STATUS_LABEL } from "@/components/admin/labels";
import { formatCount, formatInr, formatUtcDate, formatUtcDateTime, NONE_YET } from "@/components/admin/format";
import { SignupsChart } from "@/components/admin/SignupsChart";
import { LoadingState } from "@/components/ui/StateViews";
import {
  activitySentence,
  customersSentence,
  integrationsSentence,
  jobsSentence,
  modelsSentence,
  notCountedSentence,
  plural,
  revenueSentence,
  runsSentence,
  signupsSentence,
} from "./overviewSentences";

// ---- Layout --------------------------------------------------------------------

function OverviewCard({ title, sentence, children }: { title: string; sentence: string; children: ReactNode }) {
  return (
    <Card>
      <VStack gap={2}>
        <Heading level={2}>{title}</Heading>
        <Text as="p" weight="medium">{sentence}</Text>
        {children}
      </VStack>
    </Card>
  );
}

function TenantList({ items, empty = NONE_YET }: { items: { key: string; to: string; text: string; note?: string }[]; empty?: string }) {
  if (items.length === 0) return <Text type="supporting">{empty}</Text>;
  return (
    <ul className="flex flex-col gap-1">
      {items.map((item) => (
        <li key={item.key} className="text-sm">
          <Link className="focus-ring rounded font-medium text-accent hover:underline" to={item.to}>{item.text}</Link>
          {item.note && <span className="text-content-subtle"> · {item.note}</span>}
        </li>
      ))}
    </ul>
  );
}

const customerHref = (id: string) => `/admin/customers/${id}`;

function Feed({ title, rows }: { title: string; rows: { key: string; who: string; what: string; when: string }[] }) {
  return (
    <section aria-label={title}>
      <Card>
        <VStack gap={2}>
          <Heading level={2}>{title}</Heading>
          {rows.length === 0 ? (
            <Text type="supporting">{NONE_YET}</Text>
          ) : (
            <ul className="flex flex-col divide-y divide-line">
              {rows.map((row) => (
                <li key={row.key} className="flex flex-wrap items-baseline gap-x-2 py-1.5 text-sm">
                  <span className="font-medium text-content">{row.who}</span>
                  <code className="text-xs text-content-subtle">{row.what}</code>
                  <span className="ml-auto text-xs text-content-subtle">{row.when}</span>
                </li>
              ))}
            </ul>
          )}
        </VStack>
      </Card>
    </section>
  );
}

function OverviewBody({ o }: { o: Overview }) {
  const notCounted = notCountedSentence(o);
  const ran = o.forecast_runs_today.forecast + o.forecast_runs_today.hybrid;
  return (
    <VStack gap={5}>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <OverviewCard title="Customers" sentence={customersSentence(o)}>
          {notCounted && <Text type="supporting">{notCounted}</Text>}
          <Figure
            label="Active customers"
            value={formatCount(o.customers.active)}
            unit={`of ${formatCount(o.customers.total)}`}
            window="Now"
            source={
              <>
                Customer workspaces only. {formatCount(o.customers.on_trial)} on trial, {formatCount(o.customers.suspended)} suspended,{" "}
                {formatCount(o.customers.archived)} archived.
                <span className="mt-2 block font-medium">Trials ending this week</span>
                <TenantList
                  items={o.trials_ending_7d.map((t) => ({
                    key: t.tenant_id, to: customerHref(t.tenant_id), text: t.display_name,
                    note: t.due_at ? formatUtcDate(t.due_at) : undefined,
                  }))}
                />
                <span className="mt-2 block font-medium">Payment past due</span>
                <TenantList
                  items={o.past_due.map((t) => ({
                    key: t.tenant_id, to: customerHref(t.tenant_id), text: t.display_name,
                    note: t.due_at ? formatUtcDate(t.due_at) : undefined,
                  }))}
                />
              </>
            }
          />
        </OverviewCard>

        <OverviewCard title="Sign-ups" sentence={signupsSentence(o)}>
          <SignupsChart days={o.signups_30d} />
          <Text type="supporting">{`${formatCount(o.cancellations_this_month)} cancelled this month.`}</Text>
        </OverviewCard>

        <OverviewCard title="Revenue" sentence={revenueSentence(o)}>
          <Figure
            label="Monthly revenue"
            value={formatInr(o.mrr.amount_cents)}
            unit="per month"
            window={`${formatCount(o.mrr.subscriptions_counted)} ${plural(o.mrr.subscriptions_counted, "subscription", "subscriptions")} counted`}
            source={
              <>
                From subscriptions, current period.
                <span className="mt-2 block font-medium">Manual contracts</span>
                <TenantList
                  items={o.manual_contracts.map((c) => ({
                    key: c.tenant_id, to: customerHref(c.tenant_id), text: c.display_name,
                    note: `${c.contract_reference}${c.period_end ? `, until ${formatUtcDate(c.period_end)}` : ""}`,
                  }))}
                />
              </>
            }
          />
        </OverviewCard>

        <OverviewCard title="Forecast runs" sentence={runsSentence(o)}>
          <Figure
            label="Runs today"
            value={`${o.jobs_truncated ? "At least " : ""}${formatCount(ran)}`}
            window="Today (UTC)"
            source={`${formatCount(o.forecast_runs_today.forecast)} forecast and ${formatCount(o.forecast_runs_today.hybrid)} hybrid runs, from the job queues. ${o.jobs_truncated ? "Only the newest 500 jobs were read, so these are lower bounds." : ""}`}
          />
        </OverviewCard>

        <OverviewCard title="Jobs" sentence={jobsSentence(o)}>
          <Figure
            label="Waiting"
            value={`${o.jobs_truncated ? "At least " : ""}${formatCount(o.jobs.pending)}`}
            window="Now"
            source={`Pending, queued and running jobs (newest 500 read when busy). Stuck means no progress for longer than the job allows.${o.jobs_truncated ? " Only the newest 500 jobs were read, so this is a lower bound." : ""}`}
          />
        </OverviewCard>

        <OverviewCard title="Models" sentence={modelsSentence(o)}>
          <Figure
            label="Promoted models"
            value={formatCount(o.models.promoted)}
            window="Now"
            source="Customer workspaces with a promoted model, with forecasts from native Chronos‑2 only, and with no forecast yet."
          />
        </OverviewCard>

        <OverviewCard title="Integrations" sentence={integrationsSentence(o)}>
          <TenantList
            empty="Every connection is working."
            items={o.integrations_in_error.map((e) => ({
              key: `${e.tenant_id}:${e.provider}`, to: `${customerHref(e.tenant_id)}/integrations`,
              text: `${e.display_name}: ${e.provider}`,
              note: e.since ? `since ${formatUtcDate(e.since)}` : undefined,
            }))}
          />
          {o.integrations_in_error_total > o.integrations_in_error.length && (
            <Text type="supporting">{`and ${formatCount(o.integrations_in_error_total - o.integrations_in_error.length)} more`}</Text>
          )}
        </OverviewCard>

        <OverviewCard title="Activity" sentence={activitySentence(o)}>
          <Figure
            label="Signed in this week"
            value={formatCount(o.activity.last_7d)}
            window="Last 7 days"
            source={`From each customer's newest user sign-in. ${formatCount(o.activity.last_30d)} signed in within 30 days.`}
          />
        </OverviewCard>
      </div>

      <section aria-label="System health">
        <ul className="flex flex-wrap gap-2">
          {o.health_strip.map((item) => (
            <li key={item.key}>
              <Link
                to="/admin/health"
                aria-label={`${item.name}: ${COMPONENT_STATUS_LABEL[item.status]}`}
                className="focus-ring inline-flex items-center gap-2 rounded-full border border-line px-3 py-1 text-sm hover:bg-surface-2"
              >
                <span className="font-medium text-content">{item.name}</span>
                <ComponentStatusWord status={item.status} />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Feed
          title="Platform events"
          rows={o.platform_events.map((e) => ({
            key: String(e.id), who: e.actor_email ?? "System", what: e.action, when: formatUtcDateTime(e.occurred_at),
          }))}
        />
        <Feed
          title="Customer actions"
          rows={o.customer_actions.map((a, i) => ({
            key: `${a.tenant_id}:${a.occurred_at}:${i}`, who: a.display_name ?? a.tenant_id, what: a.action,
            when: formatUtcDateTime(a.occurred_at),
          }))}
        />
      </div>
    </VStack>
  );
}

export function AdminOverviewPage() {
  const query = useQuery({ queryKey: adminKeys.overview, queryFn: ({ signal }) => adminApi.overview(signal) });
  return (
    <VStack gap={5}>
      <VStack gap={1}>
        <Heading level={1} className="t-page">Overview</Heading>
        {query.data && <ObservedAt at={query.data.observed_at} />}
      </VStack>
      <AdminQuery query={query} title="Overview" loading={<LoadingState variant="card" label="Loading the overview" />}>
        {(o) => <OverviewBody o={o} />}
      </AdminQuery>
    </VStack>
  );
}

import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { DateInput } from "@astryxdesign/core/DateInput";
import { Heading } from "@astryxdesign/core/Heading";
import type { IconType } from "@astryxdesign/core/Icon";
import { Pagination } from "@astryxdesign/core/Pagination";
import { Selector } from "@astryxdesign/core/Selector";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import {
  adminApi,
  adminKeys,
  type AuditOutcome,
  type AuditParams,
  type PlatformAuditPage,
  type PlatformEvent,
  type PlatformRole,
} from "@/api/admin";
import { AdminQuery } from "@/components/admin/AdminQuery";
import { ObservedAt } from "@/components/admin/Figure";
import { formatUtcDateTime } from "@/components/admin/format";
import { humanize, ROLE_LABEL } from "@/components/admin/labels";
import { useDebounced } from "@/components/admin/useDebounced";
import { LoadingState } from "@/components/ui/StateViews";
import { CheckCircle2, Lock, Search, XCircle } from "@/components/ui/icons";

const DEBOUNCE_MS = 200;
const PAGE_SIZE = 25;
const MAX_ACTION = 100; // the API's own limit

const OUTCOMES = ["success", "failure", "denied"] as const satisfies readonly AuditOutcome[];
const OUTCOME_LABEL: Record<AuditOutcome, string> = { success: "Success", failure: "Failure", denied: "Denied" };
const OUTCOME_ICON = { success: CheckCircle2, failure: XCircle, denied: Lock } as const;
const OUTCOME_TONE: Record<AuditOutcome, string> = {
  success: "text-emerald-600 dark:text-emerald-400",
  failure: "text-rose-600 dark:text-rose-400",
  denied: "text-amber-600 dark:text-amber-400",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar day as YYYY-MM-DD, or null: "2026-02-31" and "yesterday" are both refused. */
function utcDay(value: string | null): string | null {
  if (!value || !DAY.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== value ? null : value;
}

/** The start of the day after: the API's `to` is exclusive, and the filter reads "to" as a whole day. */
function nextUtcDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

interface AuditFilters {
  action?: string;
  outcome?: AuditOutcome;
  from?: string;
  to?: string;
  tenant?: string;
  page?: number;
}

/** The filters, read from the URL. A value the API would refuse is dropped rather than sent. */
function filtersFromSearch(search: URLSearchParams): AuditFilters {
  const filters: AuditFilters = {};
  const action = search.get("action")?.trim().slice(0, MAX_ACTION);
  if (action) filters.action = action;
  const outcome = search.get("outcome");
  if (outcome && (OUTCOMES as readonly string[]).includes(outcome)) filters.outcome = outcome as AuditOutcome;
  const from = utcDay(search.get("from"));
  if (from) filters.from = from;
  const to = utcDay(search.get("to"));
  if (to) filters.to = to;
  const tenant = search.get("tenant");
  if (tenant && UUID.test(tenant)) filters.tenant = tenant.toLowerCase();
  const page = Number(search.get("page"));
  if (Number.isInteger(page) && page > 1) filters.page = page;
  return filters;
}

/** UTC days become the instants the API compares against: from 00:00 on `from` to 00:00 after `to`. */
function toParams(filters: AuditFilters): AuditParams {
  const params: AuditParams = {};
  if (filters.action) params.action = filters.action;
  if (filters.outcome) params.outcome = filters.outcome;
  if (filters.from) params.from = `${filters.from}T00:00:00Z`;
  if (filters.to) params.to = `${nextUtcDay(filters.to)}T00:00:00Z`;
  if (filters.tenant) params.tenant = filters.tenant;
  if (filters.page) params.page = filters.page;
  return params;
}

const shortId = (id: string) => `${id.slice(0, 8)}…`;

function OutcomeWord({ outcome }: { outcome: string }) {
  if (!(OUTCOMES as readonly string[]).includes(outcome)) return <span>{humanize(outcome)}</span>;
  const known = outcome as AuditOutcome;
  const Icon = OUTCOME_ICON[known];
  return (
    <span className={`inline-flex items-center gap-1 ${OUTCOME_TONE[known]}`}>
      <Icon size={14} aria-hidden="true" />
      <span>{OUTCOME_LABEL[known]}</span>
    </span>
  );
}

function EventDetails({ event }: { event: PlatformEvent }) {
  const origin = [
    event.request_id ? `Request ${event.request_id}` : null,
    event.ip_address ? `from ${event.ip_address}` : null,
  ].filter(Boolean);
  if (!event.detail && origin.length === 0 && !event.user_agent) return <Text type="supporting">—</Text>;
  return (
    <Collapsible defaultIsOpen={false} trigger={<Text type="supporting">Details</Text>}>
      <div className="flex max-w-md flex-col gap-1 pt-1">
        {event.detail && (
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-surface-2 p-2 text-xs">
            {JSON.stringify(event.detail, null, 2)}
          </pre>
        )}
        {origin.length > 0 && <Text type="supporting">{origin.join(" · ")}</Text>}
        {event.user_agent && <Text type="supporting">{`Browser: ${event.user_agent}`}</Text>}
      </div>
    </Collapsible>
  );
}

function AuditTable({ events }: { events: PlatformEvent[] }) {
  return (
    <div role="region" aria-label="Audit log table" tabIndex={0} className="focus-ring overflow-x-auto rounded-lg border border-line">
      <Table density="compact">
        <TableHeader>
          <TableRow>
            <TableHeaderCell>Time</TableHeaderCell>
            <TableHeaderCell>Actor</TableHeaderCell>
            <TableHeaderCell>Action</TableHeaderCell>
            <TableHeaderCell>Target</TableHeaderCell>
            <TableHeaderCell>Workspace</TableHeaderCell>
            <TableHeaderCell>Outcome</TableHeaderCell>
            <TableHeaderCell>Details</TableHeaderCell>
          </TableRow>
        </TableHeader>
        <TableBody>
          {events.map((event) => (
            <TableRow key={event.id}>
              <TableCell>
                <time dateTime={event.occurred_at} className="whitespace-nowrap">{formatUtcDateTime(event.occurred_at)}</time>
              </TableCell>
              <TableCell>
                <span className="block">{event.actor_email ?? "System"}</span>
                {event.actor_role && (
                  <span className="block text-xs text-content-subtle">
                    {ROLE_LABEL[event.actor_role as PlatformRole] ?? humanize(event.actor_role)}
                  </span>
                )}
              </TableCell>
              <TableCell>
                <Text type="code">{event.action}</Text>
              </TableCell>
              <TableCell>
                {humanize(event.target_type)}
                {event.target_id && <span className="block text-xs text-content-subtle" title={event.target_id}>{shortId(event.target_id)}</span>}
              </TableCell>
              <TableCell>
                {event.tenant_id ? (
                  <Link
                    to={`/admin/customers/${event.tenant_id}`}
                    title={event.tenant_id}
                    className="focus-ring rounded text-content hover:underline"
                  >
                    {shortId(event.tenant_id)}
                  </Link>
                ) : (
                  <Text type="supporting">Platform</Text>
                )}
              </TableCell>
              <TableCell>
                <OutcomeWord outcome={event.outcome} />
              </TableCell>
              <TableCell>
                <EventDetails event={event} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

type FilterKey = "action" | "outcome" | "from" | "to" | "tenant";

export function AdminAuditPage() {
  const [search, setSearch] = useSearchParams();
  const filters = useMemo(() => filtersFromSearch(search), [search]);
  const params = useMemo(() => toParams(filters), [filters]);

  const query = useQuery({
    queryKey: adminKeys.audit(params),
    queryFn: ({ signal }) => adminApi.audit(params, signal),
    placeholderData: keepPreviousData,
  });

  const setFilter = (key: FilterKey, value: string | null | undefined, replace = false) => {
    setSearch(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        next.delete("page"); // a new filter starts again at page 1
        return next;
      },
      { replace },
    );
  };
  const setPage = (page: number) => {
    setSearch((prev) => {
      const next = new URLSearchParams(prev);
      if (page > 1) next.set("page", String(page));
      else next.delete("page");
      return next;
    });
  };

  // The action box types into local state; the URL (and so the request) follows 200 ms later.
  const [text, setText] = useState(filters.action ?? "");
  const debounced = useDebounced(text.trim().slice(0, MAX_ACTION), DEBOUNCE_MS);
  useEffect(() => setText(filters.action ?? ""), [filters.action]);
  useEffect(() => {
    if (debounced === (filters.action ?? "")) return;
    setFilter("action", debounced, true);
    // setFilter is rebuilt each render; the effect only needs to follow the typed text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, filters.action]);

  const everyWorkspace = useMemo(() => {
    const next = new URLSearchParams(search);
    next.delete("tenant");
    next.delete("page");
    const rest = next.toString();
    return rest ? `?${rest}` : "";
  }, [search]);

  return (
    <VStack gap={4}>
      <VStack gap={1}>
        <Heading level={1} className="t-page">Audit log</Heading>
        <Text type="supporting">Every action taken in this console, newest first.</Text>
        {query.data && <ObservedAt at={query.data.observed_at} />}
      </VStack>

      <HStack gap={2} wrap="wrap" align="end">
        <TextInput
          type="search"
          size="sm"
          label="Filter by action"
          isLabelHidden
          placeholder="Action, e.g. platform.support_session"
          startIcon={Search as unknown as IconType}
          value={text}
          autoComplete="off"
          onChange={setText}
        />
        <Selector
          size="sm"
          label="Outcome"
          isLabelHidden
          value={filters.outcome ?? ""}
          onChange={(v) => setFilter("outcome", v)}
          options={[{ value: "", label: "Any outcome" }, ...OUTCOMES.map((o) => ({ value: o, label: OUTCOME_LABEL[o] }))]}
        />
        <DateInput
          size="sm"
          label="From (UTC)"
          value={filters.from as never}
          max={filters.to as never}
          onChange={(v) => setFilter("from", v)}
        />
        <DateInput
          size="sm"
          label="To (UTC)"
          value={filters.to as never}
          min={filters.from as never}
          onChange={(v) => setFilter("to", v)}
        />
      </HStack>

      {filters.tenant && (
        <HStack gap={2} align="center" wrap="wrap">
          <Text type="body">{`Workspace ${filters.tenant}`}</Text>
          <Link to={{ search: everyWorkspace }} className="focus-ring rounded text-sm text-accent hover:underline">
            Show every workspace
          </Link>
        </HStack>
      )}

      <AdminQuery<PlatformAuditPage>
        query={query}
        title="Audit log"
        loading={<LoadingState variant="card" label="Loading the audit log" />}
        isEmpty={(data) => data.items.length === 0}
        empty={<Text type="supporting">No events match these filters.</Text>}
      >
        {(data) => (
          <VStack gap={3}>
            <AuditTable events={data.items} />
            {data.total > data.page_size && (
              <Pagination
                page={data.page}
                totalItems={data.total}
                pageSize={data.page_size || PAGE_SIZE}
                onChange={setPage}
                label="Audit log pages"
              />
            )}
          </VStack>
        )}
      </AdminQuery>
    </VStack>
  );
}

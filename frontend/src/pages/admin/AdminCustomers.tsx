import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Heading } from "@astryxdesign/core/Heading";
import { Pagination } from "@astryxdesign/core/Pagination";
import { Selector } from "@astryxdesign/core/Selector";
import { HStack, VStack } from "@astryxdesign/core/Stack";
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import type { IconType } from "@astryxdesign/core/Icon";
import { TextInput } from "@astryxdesign/core/TextInput";
import {
  adminApi,
  adminKeys,
  type ActivityBucket,
  type BadgeLevel,
  type CustomerList,
  type CustomerListParams,
  type CustomerRow,
  type CustomerSort,
  type TenantKind,
} from "@/api/admin";
import { AdminQuery } from "@/components/admin/AdminQuery";
import { ObservedAt } from "@/components/admin/Figure";
import { formatAge, formatCount, formatNotCounted, NONE_YET } from "@/components/admin/format";
import { HealthBadge } from "@/components/admin/HealthBadge";
import {
  ACTIVITY_LABEL,
  BADGE_LEVEL_LABEL,
  INDUSTRY_CODES,
  industryLabel,
  KIND_LABEL,
  MODEL_STATUS_LABEL,
  SORT_LABEL,
  TENANT_STATUS_LABEL,
} from "@/components/admin/labels";
import { useDebounced } from "@/components/admin/useDebounced";
import { LoadingState } from "@/components/ui/StateViews";
import { Search } from "@/components/ui/icons";

const DEBOUNCE_MS = 200;
const PAGE_SIZE = 25;
const MAX_Q = 200;

const HEALTH = ["red", "yellow", "green"] as const satisfies readonly BadgeLevel[];
const ACTIVITY = ["7d", "30d", "dormant", "never"] as const satisfies readonly ActivityBucket[];
const KINDS = ["customer", "internal", "sandbox"] as const satisfies readonly TenantKind[];
const SORTS = ["health", "name", "last_login", "last_data", "last_forecast", "created"] as const satisfies readonly CustomerSort[];
const STATUSES = Object.keys(TENANT_STATUS_LABEL);

const oneOf = <T extends string>(allowed: readonly T[], value: string | null): T | undefined =>
  value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;

/**
 * The list's filters, read from the URL. A value the API would refuse is dropped rather
 * than sent, and the defaults (customers, health first, page 1) are left out.
 */
function paramsFromSearch(search: URLSearchParams): CustomerListParams {
  const params: CustomerListParams = {};
  const q = search.get("q")?.trim().slice(0, MAX_Q);
  if (q) params.q = q;
  const industry = search.get("industry");
  if (industry) params.industry = industry.slice(0, 100);
  const status = oneOf(STATUSES, search.get("status"));
  if (status) params.status = status;
  const plan = search.get("plan");
  if (plan) params.plan = plan.slice(0, 100);
  const health = oneOf(HEALTH, search.get("health"));
  if (health) params.health = health;
  const activity = oneOf(ACTIVITY, search.get("activity"));
  if (activity) params.activity = activity;
  const kind = oneOf(KINDS, search.get("kind"));
  if (kind && kind !== "customer") params.kind = kind;
  const sort = oneOf(SORTS, search.get("sort"));
  if (sort && sort !== "health") params.sort = sort;
  const page = Number(search.get("page"));
  if (Number.isInteger(page) && page > 1) params.page = page;
  return params;
}

const usedOfAllowed = (used: number | null, allowed: number | null) =>
  `${used === null ? "—" : formatCount(used)} / ${allowed === null ? "no limit" : formatCount(allowed)}`;

const customerHref = (id: string) => `/admin/customers/${id}`;

/** A click anywhere on a row follows that row's name link, unless it landed on another control. */
function followRowLink(event: MouseEvent<HTMLDivElement>, navigate: (to: string) => void) {
  const target = event.target as Element;
  if (target.closest("a, button, input, select, textarea")) return;
  const link = target.closest("tr")?.querySelector<HTMLAnchorElement>("a[data-row-link]");
  if (link) navigate(link.getAttribute("href") ?? "");
}

function CustomerTable({ rows }: { rows: CustomerRow[] }) {
  const navigate = useNavigate();
  const now = new Date();
  return (
    // The table scrolls inside its own region so the filters and pagination stay put.
    <div
      role="region"
      aria-label="Customer list"
      tabIndex={0}
      className="focus-ring overflow-x-auto rounded-lg border border-line [&_tbody_tr:hover]:bg-surface-2 [&_tbody_tr]:cursor-pointer"
      onClick={(event) => followRowLink(event, navigate)}
    >
      <div className="min-w-[76rem]">
        <Table density="compact">
        <TableHeader>
          <TableRow>
            <TableHeaderCell>Name</TableHeaderCell>
            <TableHeaderCell>Industry</TableHeaderCell>
            <TableHeaderCell>Plan</TableHeaderCell>
            <TableHeaderCell>Status</TableHeaderCell>
            <TableHeaderCell>Health</TableHeaderCell>
            <TableHeaderCell>Users</TableHeaderCell>
            <TableHeaderCell>Active SKUs</TableHeaderCell>
            <TableHeaderCell>Last login</TableHeaderCell>
            <TableHeaderCell>Last data</TableHeaderCell>
            <TableHeaderCell>Last forecast</TableHeaderCell>
            <TableHeaderCell>Model</TableHeaderCell>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.tenant_id}>
              <TableCell>
                <Link
                  data-row-link
                  to={customerHref(row.tenant_id)}
                  className="focus-ring rounded font-medium text-content hover:underline"
                >
                  {row.display_name}
                </Link>
                <span className="block text-xs text-content-subtle">{row.slug}</span>
              </TableCell>
              <TableCell>{industryLabel(row.industry)}</TableCell>
              <TableCell>{row.plan_name ?? "No plan"}</TableCell>
              <TableCell>{TENANT_STATUS_LABEL[row.status as keyof typeof TENANT_STATUS_LABEL] ?? row.status}</TableCell>
              <TableCell>
                <HealthBadge badge={row.badge} />
              </TableCell>
              <TableCell>{usedOfAllowed(row.users_active, row.max_users)}</TableCell>
              <TableCell>{usedOfAllowed(row.active_skus, row.max_skus)}</TableCell>
              <TableCell>{row.last_login_at ? formatAge(row.last_login_at, now) : NONE_YET}</TableCell>
              <TableCell>{row.last_sale_at ? formatAge(row.last_sale_at, now) : NONE_YET}</TableCell>
              <TableCell>{row.last_forecast_at ? formatAge(row.last_forecast_at, now) : NONE_YET}</TableCell>
              <TableCell>{MODEL_STATUS_LABEL[row.model_status]}</TableCell>
            </TableRow>
          ))}
        </TableBody>
        </Table>
      </div>
    </div>
  );
}

type FilterKey = "industry" | "status" | "plan" | "health" | "activity" | "kind" | "sort";

function options(anyLabel: string, entries: [string, string][]) {
  return [{ value: "", label: anyLabel }, ...entries.map(([value, label]) => ({ value, label }))];
}

export function AdminCustomersPage() {
  const [search, setSearch] = useSearchParams();
  const params = useMemo(() => paramsFromSearch(search), [search]);

  const query = useQuery({
    queryKey: adminKeys.customers(params),
    queryFn: ({ signal }) => adminApi.customers(params, signal),
    placeholderData: keepPreviousData,
  });

  // The search box types into local state; the URL (and so the request) follows 200 ms later.
  const [text, setText] = useState(params.q ?? "");
  const debounced = useDebounced(text.trim(), DEBOUNCE_MS);
  useEffect(() => setText(params.q ?? ""), [params.q]);
  useEffect(() => {
    if (debounced === (params.q ?? "")) return;
    setSearch(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (debounced) next.set("q", debounced.slice(0, MAX_Q));
        else next.delete("q");
        next.delete("page");
        return next;
      },
      { replace: true },
    );
  }, [debounced, params.q, setSearch]);

  const setFilter = (key: FilterKey, value: string | null) => {
    setSearch((prev) => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value);
      else next.delete(key);
      next.delete("page"); // a new filter starts again at page 1
      return next;
    });
  };
  const setPage = (page: number) => {
    setSearch((prev) => {
      const next = new URLSearchParams(prev);
      if (page > 1) next.set("page", String(page));
      else next.delete("page");
      return next;
    });
  };

  // Plans have no catalogue the console can read, so the choices are the plans seen in the list.
  const planOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const row of query.data?.items ?? []) if (row.plan_id) seen.set(row.plan_id, row.plan_name ?? row.plan_id);
    if (params.plan && !seen.has(params.plan)) seen.set(params.plan, params.plan);
    return options("Any plan", [...seen.entries()]);
  }, [query.data, params.plan]);

  return (
    <VStack gap={4}>
      <VStack gap={1}>
        <Heading level={1} className="t-page">Customers</Heading>
        {query.data && <ObservedAt at={query.data.observed_at} />}
      </VStack>

      <HStack gap={2} wrap="wrap" align="end">
        <TextInput
          type="search"
          size="sm"
          label="Search customers"
          isLabelHidden
          placeholder="Name, slug or workspace id"
          startIcon={Search as unknown as IconType}
          value={text}
          autoComplete="off"
          onChange={setText}
        />
        <Selector
          size="sm"
          label="Industry"
          isLabelHidden
          value={params.industry ?? ""}
          onChange={(v) => setFilter("industry", v)}
          options={options("Any industry", INDUSTRY_CODES.map((code) => [code, industryLabel(code)]))}
        />
        <Selector
          size="sm"
          label="Status"
          isLabelHidden
          value={params.status ?? ""}
          onChange={(v) => setFilter("status", v)}
          options={options("Any status", Object.entries(TENANT_STATUS_LABEL))}
        />
        <Selector
          size="sm"
          label="Plan"
          isLabelHidden
          value={params.plan ?? ""}
          onChange={(v) => setFilter("plan", v)}
          options={planOptions}
        />
        <Selector
          size="sm"
          label="Health"
          isLabelHidden
          value={params.health ?? ""}
          onChange={(v) => setFilter("health", v)}
          options={options("Any health", Object.entries(BADGE_LEVEL_LABEL))}
        />
        <Selector
          size="sm"
          label="Activity"
          isLabelHidden
          value={params.activity ?? ""}
          onChange={(v) => setFilter("activity", v)}
          options={options("Any activity", Object.entries(ACTIVITY_LABEL))}
        />
        <Selector
          size="sm"
          label="Kind"
          isLabelHidden
          value={params.kind ?? "customer"}
          onChange={(v) => setFilter("kind", v === "customer" ? null : v)}
          options={Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }))}
        />
        <Selector
          size="sm"
          label="Sort"
          isLabelHidden
          value={params.sort ?? "health"}
          onChange={(v) => setFilter("sort", v === "health" ? null : v)}
          options={Object.entries(SORT_LABEL).map(([value, label]) => ({ value, label: `Sort: ${label}` }))}
        />
      </HStack>

      <AdminQuery<CustomerList>
        query={query}
        title="Customers"
        loading={<LoadingState variant="card" label="Loading customers" />}
        isEmpty={(data) => data.items.length === 0}
        empty={<Text type="supporting">No customers match these filters.</Text>}
      >
        {(data) => {
          const notCounted = formatNotCounted(data.not_counted);
          return (
            <VStack gap={3}>
              <CustomerTable rows={data.items} />
              {data.total > data.page_size && (
                <Pagination
                  page={data.page}
                  totalItems={data.total}
                  pageSize={data.page_size || PAGE_SIZE}
                  onChange={setPage}
                  label="Customer pages"
                />
              )}
              {notCounted && <Text type="supporting">{notCounted}</Text>}
            </VStack>
          );
        }}
      </AdminQuery>
    </VStack>
  );
}

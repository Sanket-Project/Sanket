import { useId, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Heading } from "@astryxdesign/core/Heading";
import type { IconType } from "@astryxdesign/core/Icon";
import { Pagination } from "@astryxdesign/core/Pagination";
import { VStack } from "@astryxdesign/core/Stack";
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import {
  adminApi,
  adminKeys,
  type DataCoverage,
  type DataQualityReport,
  type ImportItem,
  type ImportPage,
  type SkuPage,
} from "@/api/admin";
import { AdminQuery } from "@/components/admin/AdminQuery";
import { Figure } from "@/components/admin/Figure";
import { formatCount, formatUtcDate, formatUtcDateTime, NONE_YET } from "@/components/admin/format";
import { Gated, SupportPrompt } from "@/components/admin/SupportPrompt";
import { useDebounced } from "@/components/admin/useDebounced";
import { AlertTriangle, Search } from "@/components/ui/icons";
import { LoadingState } from "@/components/ui/StateViews";

const PAGE_SIZE = 25;
const MAX_Q = 100;
const FEW_WEEKS = 12;
const SOURCE = "The workspace's own tables, read inside its workspace.";

const dateOrNone = (iso: string | null) => (iso ? formatUtcDate(iso) : NONE_YET);

// ---- Coverage (always visible) -----------------------------------------------------

function Coverage({ data }: { data: DataCoverage }) {
  const quality = data.quality;
  return (
    <VStack gap={3}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Figure label="Active SKUs" value={formatCount(data.active_skus)} unit="SKUs" window="Now" source={SOURCE} />
        <Figure label="Products" value={formatCount(data.products)} unit="products" window="Now" source={SOURCE} />
        <Figure label="Active locations" value={formatCount(data.active_locations)} unit="locations" window="Now" source={SOURCE} />
        <Figure label="Sales rows" value={formatCount(data.sales_rows)} unit="rows" window="All time" source={SOURCE} />
        <Figure label="First sale" value={dateOrNone(data.first_sale_at)} source={SOURCE} />
        <Figure label="Last sale" value={dateOrNone(data.last_sale_at)} source={SOURCE} />
        <Figure
          label="History"
          value={data.weeks_covered === null ? null : formatCount(data.weeks_covered)}
          unit="weeks"
          window="First sale to last sale"
          source={`${SOURCE} Whole weeks between the first and the last sale.`}
          unavailableReason="No sales yet, so there is no history to measure."
        />
        <Figure
          label="Last import"
          value={data.last_import_at ? formatUtcDateTime(data.last_import_at) : NONE_YET}
          source="The newest import recorded in the workspace's audit log."
        />
        <Figure
          label="Data quality"
          value={quality ? `${quality.score} of 100` : null}
          window={quality ? `Grade ${quality.grade} · ${formatCount(quality.issues_found)} ${quality.issues_found === 1 ? "issue" : "issues"}` : undefined}
          source="The data quality audit, run on the workspace's data when this page loaded."
          unavailableReason={data.quality_unavailable_reason}
        />
      </div>
      {data.weeks_covered !== null && data.weeks_covered < FEW_WEEKS && (
        <p className="t-body flex items-center gap-2 text-amber-900">
          <AlertTriangle size={16} aria-hidden="true" />
          Under 12 weeks of history: forecasts stay rough until more sales arrive.
        </p>
      )}
    </VStack>
  );
}

// ---- Gated sections ----------------------------------------------------------------

function GatedSection({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-2">
      <Heading level={2} id={headingId}>{title}</Heading>
      <Gated>{children}</Gated>
    </section>
  );
}

const SEVERITY_LABEL = { critical: "Critical", warning: "Warning", info: "Note" } as const;

function QualityFindings({ tenantId }: { tenantId: string }) {
  const query = useQuery({
    queryKey: adminKeys.customerTab(tenantId, "quality"),
    queryFn: ({ signal }) => adminApi.dataQuality(tenantId, signal),
  });
  return (
    <AdminQuery<DataQualityReport>
      query={query}
      title="Data quality findings"
      onSupportRequired={() => <SupportPrompt refused />}
    >
      {(report) =>
        report.findings.length === 0 ? (
          <Text type="supporting">{`No problems found in ${formatCount(report.checks_run)} checks.`}</Text>
        ) : (
          <ul className="flex flex-col gap-3">
            {report.findings.map((f) => (
              <li key={f.key} className="rounded-lg border border-line p-3">
                <p className="t-body font-medium">
                  {`${SEVERITY_LABEL[f.severity] ?? f.severity}: `}
                  <span>{f.label}</span>
                  {` (${formatCount(f.count)})`}
                </p>
                <p className="t-body text-content-subtle">{f.why_it_matters}</p>
                <p className="t-body">{f.how_to_fix}</p>
              </li>
            ))}
          </ul>
        )
      }
    </AdminQuery>
  );
}

function SkuList({ tenantId }: { tenantId: string }) {
  const [text, setText] = useState("");
  const [page, setPage] = useState(1);
  const q = useDebounced(text.trim().slice(0, MAX_Q), 200);
  const params = { q: q || undefined, page, page_size: PAGE_SIZE };
  const query = useQuery({
    queryKey: adminKeys.customerTab(tenantId, "skus", params),
    queryFn: ({ signal }) => adminApi.skus(tenantId, params, signal),
  });
  return (
    <VStack gap={2}>
      <TextInput
        type="search"
        size="sm"
        label="Search SKUs"
        isLabelHidden
        placeholder="SKU code or product name"
        startIcon={Search as unknown as IconType}
        value={text}
        autoComplete="off"
        onChange={(value) => {
          setText(value);
          setPage(1);
        }}
      />
      <AdminQuery<SkuPage> query={query} title="SKUs" onSupportRequired={() => <SupportPrompt refused />}>
        {(data) =>
          data.items.length === 0 ? (
            <Text type="supporting">{q ? `No SKUs match “${q}”.` : NONE_YET}</Text>
          ) : (
            <VStack gap={2}>
              <div role="region" aria-label="SKUs table" tabIndex={0} className="focus-ring overflow-x-auto rounded-lg border border-line">
                <Table density="compact">
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>SKU</TableHeaderCell>
                      <TableHeaderCell>Product</TableHeaderCell>
                      <TableHeaderCell>Category</TableHeaderCell>
                      <TableHeaderCell>Active</TableHeaderCell>
                      <TableHeaderCell>Added</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.items.map((sku) => (
                      <TableRow key={sku.sku_id}>
                        <TableCell>{sku.sku_code}</TableCell>
                        <TableCell>{sku.product_name ?? NONE_YET}</TableCell>
                        <TableCell>{sku.category ?? NONE_YET}</TableCell>
                        <TableCell>{sku.is_active ? "Yes" : "No"}</TableCell>
                        <TableCell>{formatUtcDate(sku.created_at)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {data.total > PAGE_SIZE && (
                <Pagination page={page} totalItems={data.total} pageSize={PAGE_SIZE} onChange={setPage} label="SKU pages" />
              )}
            </VStack>
          )
        }
      </AdminQuery>
    </VStack>
  );
}

/** "rows: 1200 · file_name: sales.xlsx" — the first few facts an import recorded. */
function importFacts(item: ImportItem): string {
  const facts = Object.entries(item.detail ?? {})
    .filter(([, value]) => value !== null && typeof value !== "object")
    .slice(0, 4)
    .map(([key, value]) => `${key}: ${String(value)}`);
  return facts.length ? facts.join(" · ") : "No details recorded";
}

function ImportHistory({ tenantId }: { tenantId: string }) {
  const [page, setPage] = useState(1);
  const params = { page, page_size: PAGE_SIZE };
  const query = useQuery({
    queryKey: adminKeys.customerTab(tenantId, "imports", params),
    queryFn: ({ signal }) => adminApi.imports(tenantId, params, signal),
  });
  return (
    <AdminQuery<ImportPage> query={query} title="Import history" onSupportRequired={() => <SupportPrompt refused />}>
      {(data) => (
        data.items.length === 0 ? (
          <Text type="supporting">{NONE_YET}</Text>
        ) : (
          <VStack gap={2}>
            <div role="region" aria-label="Import history table" tabIndex={0} className="focus-ring overflow-x-auto rounded-lg border border-line">
              <Table density="compact">
                <TableHeader>
                  <TableRow>
                    <TableHeaderCell>When</TableHeaderCell>
                    <TableHeaderCell>Action</TableHeaderCell>
                    <TableHeaderCell>By</TableHeaderCell>
                    <TableHeaderCell>Details</TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((item) => (
                    <TableRow key={item.audit_id}>
                      <TableCell>{formatUtcDateTime(item.occurred_at)}</TableCell>
                      <TableCell>
                        <code className="text-xs">{item.action}</code>
                      </TableCell>
                      <TableCell>{item.user_email ?? NONE_YET}</TableCell>
                      <TableCell>{importFacts(item)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {data.total > PAGE_SIZE && (
              <Pagination page={page} totalItems={data.total} pageSize={PAGE_SIZE} onChange={setPage} label="Import pages" />
            )}
          </VStack>
        )
      )}
    </AdminQuery>
  );
}

/** What data the customer has (always), and the rows themselves (inside a support session). */
export function DataTab({ tenantId }: { tenantId: string }) {
  const coverage = useQuery({
    queryKey: adminKeys.customerTab(tenantId, "data"),
    queryFn: ({ signal }) => adminApi.customerData(tenantId, signal),
  });
  return (
    <VStack gap={6}>
      <AdminQuery<DataCoverage> query={coverage} title="Data coverage" loading={<LoadingState variant="card" label="Loading data coverage" />}>
        {(data) => <Coverage data={data} />}
      </AdminQuery>
      <GatedSection title="Data quality findings">
        <QualityFindings tenantId={tenantId} />
      </GatedSection>
      <GatedSection title="SKUs">
        <SkuList tenantId={tenantId} />
      </GatedSection>
      <GatedSection title="Import history">
        <ImportHistory tenantId={tenantId} />
      </GatedSection>
    </VStack>
  );
}

import { useMutation } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { useId, useState, type FormEvent, type ReactNode } from "react";

import { roiApi, type WorkingCapitalAuditResult } from "@/api/roi";
import { BandCard } from "@/components/astryx/BandCard";
import { Button } from "@/components/ui/Button";
import { Disclosure } from "@/components/ui/Disclosure";
import { FileDropzone } from "@/components/ui/FileDropzone";
import { Download } from "@/components/ui/icons";
import { DataTable, type Column } from "@/components/ui/Table";
import { getErrorMessage, getServerErrorMessage, isServerError } from "@/utils/errors";
import { fmtDate } from "@/utils/format";

const TEMPLATE = "working-capital-audit.csv";
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const formatQuantity = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const fmt = (value: number) => formatQuantity.format(value);
const skuCount = (value: number) => `${fmt(value)} ${value === 1 ? "SKU" : "SKUs"}`;
const unavailable = "Unavailable";

interface ComparisonRow {
  metric: string;
  baseline: string;
  sanket: string;
  change: string;
}

const columns: Column<ComparisonRow>[] = [
  { key: "metric", header: "Measure", render: (row) => row.metric, rowHeader: true, priority: "primary" },
  { key: "baseline", header: "ERP or Excel", render: (row) => row.baseline, align: "right" },
  { key: "sanket", header: "Sanket", render: (row) => row.sanket, align: "right" },
  { key: "change", header: "Change with Sanket", render: (row) => row.change, align: "right" },
];

const quantityChange = (avoided: number, unit: string) => {
  if (avoided === 0) return "No change";
  const amount = Math.abs(avoided);
  return `${fmt(amount)} ${avoided > 0 ? "fewer" : "more"} ${unit}${amount === 1 ? "" : "s"}`;
};

const fillRate = (percentage: number | null) => percentage === null ? unavailable : `${fmt(percentage)}%`;

const fillRateChange = (delta: number | null) => {
  if (delta === null) return unavailable;
  if (delta === 0) return "No change";
  const amount = Math.abs(delta);
  return `${fmt(amount)} percentage point${amount === 1 ? "" : "s"} ${delta > 0 ? "higher" : "lower"}`;
};

function serviceRows({ baseline, sanket, savings }: WorkingCapitalAuditResult): ComparisonRow[] {
  return [
    { metric: "Unmet units", baseline: fmt(baseline.unmet_units), sanket: fmt(sanket.unmet_units),
      change: quantityChange(savings.unmet_units_avoided, "unit") },
    { metric: "SKU-weeks with a stockout", baseline: fmt(baseline.stockout_weeks), sanket: fmt(sanket.stockout_weeks),
      change: quantityChange(savings.stockout_weeks_avoided, "SKU-week") },
    { metric: "Fill rate", baseline: fillRate(baseline.fill_rate_pct), sanket: fillRate(sanket.fill_rate_pct),
      change: fillRateChange(savings.fill_rate_delta_pct) },
  ];
}

function currencyRows({ currency, baseline, sanket, savings }: WorkingCapitalAuditResult["currencies"][number]): ComparisonRow[] {
  const formatter = new Intl.NumberFormat("en-IN", { style: "currency", currency, currencyDisplay: "code" });
  const money = (value: number | null) => value === null ? unavailable : formatter.format(value);
  const change = (saved: number | null) => {
    if (saved === null) return unavailable;
    if (saved === 0) return "No change";
    return `${money(Math.abs(saved))} ${saved > 0 ? "lower" : "higher"}`;
  };
  return [
    { metric: "Average inventory value (cash tied up)", baseline: money(baseline.average_inventory_value),
      sanket: money(sanket.average_inventory_value), change: change(savings.working_capital_released) },
    { metric: "Holding cost", baseline: money(baseline.holding_cost), sanket: money(sanket.holding_cost),
      change: change(savings.holding_cost_saved) },
    { metric: "Stockout cost", baseline: money(baseline.stockout_cost), sanket: money(sanket.stockout_cost),
      change: change(savings.stockout_cost_saved) },
  ];
}

function missingCosts({ missing_unit_cost_skus, missing_stockout_cost_skus }: WorkingCapitalAuditResult["currencies"][number]) {
  const notes = [];
  if (missing_unit_cost_skus) notes.push(`Unit cost is missing for ${skuCount(missing_unit_cost_skus)}.`);
  if (missing_stockout_cost_skus) notes.push(`Cost per missed unit is missing for ${skuCount(missing_stockout_cost_skus)}.`);
  return notes.join(" ");
}

/** A tinted, named panel for one result table: inside the audit card, so not a card of its own. */
function ResultPanel({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-xl bg-surface-2/70 p-4">
      <h4 id={id} className="text-sm font-semibold text-content">{title}</h4>
      {description && <p className="mt-0.5 text-xs text-content-muted">{description}</p>}
      <div className="mt-3 min-w-0">{children}</div>
    </section>
  );
}

function AuditResults({ result }: { result: WorkingCapitalAuditResult }) {
  const date = (week: string) => fmtDate(week, "d MMM yyyy");
  const period = `${date(result.first_week)} to ${date(result.last_week)}`;
  const scope = `${skuCount(result.sku_count)} over ${fmt(result.weeks)} weeks`;
  const model = result.forecast_model === "chronos2" ? "Chronos-2" : result.forecast_model;
  return (
    <article className="mt-5 min-w-0 space-y-4" aria-label="Audit results">
      <header>
        <h3 className="t-card">Simulation results</h3>
        <p className="t-body mt-1">Weeks of {period} · {scope}. Estimates use recorded sales.</p>
      </header>

      {result.currencies.map((currency) => (
        <ResultPanel key={currency.currency} title={`Inventory costs in ${currency.currency}`} description={missingCosts(currency)}>
          <DataTable caption={`Inventory cost comparison in ${currency.currency}`} data={currencyRows(currency)}
            columns={columns} rowKey={(row) => row.metric} density="compact" mobile="cards" />
        </ResultPanel>
      ))}

      <ResultPanel title="Sales and stockouts">
        <DataTable caption="Stock and fulfilment comparison" data={serviceRows(result)} columns={columns}
          rowKey={(row) => row.metric} density="compact" mobile="cards" />
      </ResultPanel>

      {result.warnings.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-sm text-content-muted" aria-label="Data limitations">
          {result.warnings.map((warning) => <li key={`${warning.code}-${warning.message}`}>{warning.message}</li>)}
        </ul>
      )}

      <Disclosure title="How we simulated these orders">
        <ul className="list-disc space-y-2 pl-4 text-sm text-content-muted">
          <li>Both simulations start with the same opening stock and an empty incoming order queue.</li>
          <li>The baseline uses orders from your CSV. Sanket uses {model} forecasts and reviews orders every {result.assumptions.review_period_days} days.</li>
          <li>Lead times round up to complete weeks. The annual holding cost rate is {fmt(result.assumptions.holding_cost_rate * 100)}%.</li>
          <li>A stockout week counts separately for each SKU that ran short. Historical stockouts may hide demand in the sales records.</li>
        </ul>
      </Disclosure>
    </article>
  );
}

export function WorkingCapitalAudit({ readOnly }: { readOnly: boolean }) {
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const audit = useMutation({ mutationFn: (selected: File) => roiApi.workingCapitalAudit(selected), gcTime: 0, networkMode: "always" });
  const timedOut = isAxiosError(audit.error) && audit.error.response?.status === 504;
  const uploadError = audit.isError && (timedOut
    ? "The audit timed out. Try a CSV with fewer SKUs."
    : isServerError(audit.error)
      ? getServerErrorMessage(audit.error)
      : getErrorMessage(audit.error, "The audit could not be run. Try uploading the CSV again."));
  const message = fileError || uploadError;

  const selectFile = (selected: File | null) => {
    audit.reset();
    const error = selected && (!/\.csv$/i.test(selected.name)
      ? "Choose a CSV file."
      : selected.size === 0
        ? "The CSV is empty. Add your weekly SKU records."
        : selected.size > MAX_FILE_BYTES ? "Choose a CSV no larger than 2 MiB." : null);
    setFileError(error);
    setFile(error ? null : selected);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (file && !readOnly && !audit.isPending) audit.mutate(file);
  };

  return (
    <BandCard title="Working capital audit"
      subtitle="Compare your ERP or Excel orders with Sanket’s suggested orders using the same recorded sales.">
      <div className="grid items-start gap-5 md:grid-cols-2">
        <form className="min-w-0 space-y-3" aria-label="Upload audit CSV" onSubmit={submit}>
          <FileDropzone file={file} onFile={selectFile} accept=".csv,text/csv" label="Choose a weekly SKU CSV"
            hint="CSV · up to 2 MiB and 100 SKUs" disabled={readOnly || audit.isPending}
            className="rounded-xl focus-within:ring-2 focus-within:ring-accent" />
          <Button type="submit" disabled={readOnly || !file} loading={audit.isPending}>Run audit</Button>
          {readOnly && <p className="text-sm text-content-muted">Running an audit requires workspace edit access.</p>}
          {audit.isPending && <p role="status" className="text-sm text-content-muted">Running the simulation…</p>}
          {audit.isSuccess && <p role="status" className="sr-only">Simulation complete</p>}
          {message && <p role="alert" className="text-sm font-medium text-danger">{message}</p>}
        </form>

        <aside className="min-w-0 space-y-3">
          <h3 className="t-card">Prepare your CSV</h3>
          <p className="t-body">Use one row per SKU per complete Monday week, with 52–104 consecutive weeks and the same last week for every SKU.</p>
          <p className="t-body">The audit compares the final eight weeks. Include baseline order quantities for those weeks and enter opening stock on the earliest of the eight weeks. Enter zero for weeks with no orders.</p>
          <p className="t-body">Include lead time and currency per SKU. Unit costs provide the inventory value and holding cost estimates.</p>
          <a href={`${import.meta.env.BASE_URL}templates/${TEMPLATE}`} download={TEMPLATE}
            className="btn-secondary w-fit px-3 py-2 text-sm">
            <Download size={16} aria-hidden="true" /> Download CSV template
          </a>
        </aside>
      </div>
      {audit.data && <AuditResults result={audit.data} />}
    </BandCard>
  );
}

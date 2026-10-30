import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  Upload,
  FileSpreadsheet,
  Download,
  CheckCircle,
  XCircle,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  BookOpen,
  Info,
  Layers,
  ArrowRight,
} from "@/components/ui/icons";
import { Button } from "@/components/ui/Button";
import { FileDropzone } from "@/components/ui/FileDropzone";
import { MetricTile } from "@/components/ui/MetricTile";
import { Modal } from "@/components/ui/Modal";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { DataTable } from "@/components/ui/Table";
import type { ParsedRow, ParseResult, ValidationResult } from "@/utils/csvImport";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { industryDisplay } from "@/utils/colors";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ImportResult {
  created: number;
  skipped: number;
  failed: number;
  errors: Array<{ row: ParsedRow; reason: string }>;
}

export interface ImportModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  /** Column names expected in the file (shown in hint) */
  requiredColumns: readonly string[];
  optionalColumns?: readonly string[];
  /** Called to parse + validate the file contents */
  onParse: (file: File) => Promise<{ parsed: ParseResult; validation: ValidationResult }>;
  /** Called to run the actual bulk import — receives validated rows */
  onImport: (
    rows: ParsedRow[],
    onProgress: (done: number, total: number) => void,
  ) => Promise<ImportResult>;
  /** Download a template CSV */
  onDownloadTemplate: () => void;
  /** Extra tip shown below the column list */
  tip?: string;

  /** Manual entry configuration for single item tab */
  manualEntry?: {
    label: string;
    content: ReactNode;
    onSubmit: () => void | Promise<void>;
    isSubmitting?: boolean;
    submitLabel?: string;
  };
  defaultTab?: "manual" | "import";
}

// ─── Sub-components ───────────────────────────────────────────────────────────

type Phase = "idle" | "preview" | "importing" | "done";
type Tab = "manual" | "import";

const ProgressBar = ({ done, total }: { done: number; total: number }) => {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <div className="space-y-2 rounded-xl border border-line bg-surface p-4">
      <div className="flex justify-between text-xs font-medium text-content-muted">
        <span>Importing rows...</span>
        <span className="tabular-nums">{done} / {total}</span>
      </div>
      <div role="progressbar" aria-label="Import progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-surface-3">
        <div className="h-full rounded-full bg-accent transition-[width] duration-base ease-standard" style={{ width: `${pct}%` }} />
      </div>
      <div className="flex items-center justify-between text-xs text-content-subtle">
        <span>{pct}% complete</span>
        <span>Please do not refresh this page</span>
      </div>
    </div>
  );
};

const Disclosure = ({ open, onToggle, tone, children, label }: { open: boolean; onToggle: () => void; tone: "warning" | "danger"; label: string; children: ReactNode }) => {
  const color = tone === "danger" ? "text-rose-700 dark:text-rose-300" : "text-amber-700 dark:text-amber-300";
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      <button type="button" aria-expanded={open} onClick={onToggle} className={`focus-ring flex w-full items-center justify-between px-4 py-3 text-xs font-semibold ${color}`}>
        <span className="flex items-center gap-2">
          {tone === "danger" ? <XCircle size={14} aria-hidden="true" /> : <AlertCircle size={14} aria-hidden="true" />}
          {label}
        </span>
        {open ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
      </button>
      {open && <div className={`max-h-40 space-y-1.5 overflow-y-auto border-t border-line px-4 py-3 text-xs ${color}`}>{children}</div>}
    </div>
  );
};

const ErrorNote = ({ children }: { children: ReactNode }) => (
  <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-medium text-rose-700 dark:text-rose-300">
    <XCircle size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
    <span>{children}</span>
  </div>
);

const INDUSTRY_CATEGORY_GUIDELINES: Record<string, string[]> = {
  fashion: ["Women's Apparel", "Men's Apparel", "Footwear", "Accessories", "Bags"],
  electronics: ["Smartphones", "Laptops", "Audio", "Smart Home", "Tablets", "Accessories"],
  pharma: ["Oncology", "Allergy", "Metabolic", "Antibiotics", "Cardiovascular"],
  agrocenter: ["Fertilizers", "Seeds", "Pesticides", "Irrigation", "Soil Amendments"],
  hardware: ["Power Tools", "Fasteners", "Electrical", "Plumbing", "Building Materials", "Safety"],
};

// ─── Main component ───────────────────────────────────────────────────────────

export const ImportModal = ({
  open,
  onClose,
  title,
  description,
  requiredColumns,
  optionalColumns = [],
  onParse,
  onImport,
  onDownloadTemplate,
  tip,
  manualEntry,
  defaultTab = "manual",
}: ImportModalProps) => {
  const industry = useWorkspaceIndustry();
  const displayName = industryDisplay[industry];
  const hasManual = Boolean(manualEntry);

  const [activeTab, setActiveTab] = useState<Tab>(hasManual ? defaultTab : "import");
  const [phase, setPhase] = useState<Phase>("idle");
  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [result, setResult] = useState<ImportResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);

  const reset = useCallback(() => {
    setPhase("idle");
    setFile(null);
    setParsed(null);
    setValidation(null);
    setProgress({ done: 0, total: 0 });
    setResult(null);
    setParseError(null);
    setShowErrors(false);
  }, []);

  // The rows keep posting after a dismiss, so an import in flight holds the dialog open.
  const handleClose = () => {
    if (phase === "importing") return;
    reset();
    onClose();
  };

  // Sync tab choice with default tab prop when opening
  useEffect(() => {
    if (open) {
      setActiveTab(hasManual ? defaultTab : "import");
      reset();
    }
  }, [open, defaultTab, hasManual, reset]);

  const processFile = async (f: File) => {
    setFile(f);
    setParseError(null);
    try {
      const { parsed: p, validation: v } = await onParse(f);
      if (p.errors.length > 0 && p.rows.length === 0) {
        setParseError(p.errors[0]);
        return;
      }
      setParsed(p);
      setValidation(v);
      setPhase("preview");
    } catch (e) {
      setParseError(String(e));
    }
  };

  const handleImport = async () => {
    if (!validation) return;
    setPhase("importing");
    setProgress({ done: 0, total: validation.valid.length });

    try {
      const res = await onImport(validation.valid, (done, total) => {
        setProgress({ done, total });
      });
      setResult(res);
    } catch (e) {
      setResult({
        created: 0,
        skipped: 0,
        failed: validation.valid.length,
        errors: [{ row: {}, reason: String(e) }],
      });
    }
    setPhase("done");
  };

  const manual = activeTab === "manual" && manualEntry;
  const previewHeaders = parsed?.headers.slice(0, 6) ?? [];

  const footer = manual ? (
    <>
      <Button variant="secondary" onClick={handleClose} disabled={manualEntry.isSubmitting}>Cancel</Button>
      <Button loading={manualEntry.isSubmitting} onClick={manualEntry.onSubmit}>
        {manualEntry.submitLabel ?? "Create Product"}
        <ArrowRight size={14} aria-hidden="true" />
      </Button>
    </>
  ) : phase === "done" ? (
    <Button variant="secondary" onClick={handleClose}>Close</Button>
  ) : (
    <>
      <Button variant="secondary" onClick={handleClose} disabled={phase === "importing"}>Cancel</Button>
      {phase === "preview" && (
        <Button onClick={handleImport} disabled={!validation || validation.valid.length === 0} icon={<Upload size={14} aria-hidden="true" />}>
          Import {validation?.valid.length ?? 0} rows
        </Button>
      )}
    </>
  );

  return (
    <Modal open={open} onClose={handleClose} size="xl" title={manual ? "Add New Product" : title} footer={footer}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-content-muted">{manual ? "Manually fill out product details" : description}</p>
          {manualEntry && (
            <SegmentedControl<Tab>
              label="How to add"
              size="sm"
              value={activeTab}
              onChange={setActiveTab}
              options={[{ value: "manual", label: manualEntry.label }, { value: "import", label: "Bulk Import (CSV)" }]}
            />
          )}
        </div>

        <div className="flex flex-col gap-5 md:flex-row">
          {/* Guidelines and context */}
          <div className="w-full shrink-0 space-y-4 md:w-[35%]">
            {manual ? (
              <>
                <div>
                  <p className="t-label flex items-center gap-1.5"><Layers size={12} aria-hidden="true" /> Target Catalogue</p>
                  <p className="t-card mt-1">{displayName}</p>
                </div>
                <div className="space-y-2 rounded-xl border border-line bg-surface-2 p-4">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-content"><BookOpen size={13} aria-hidden="true" /> Quick Guidelines</p>
                  <ul className="list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-content-muted">
                    <li>Required fields are marked with an asterisk (<span className="text-rose-600 dark:text-rose-400">*</span>).</li>
                    <li>Set an <strong className="font-semibold text-content">External ID</strong> to match SKU codes and link logistics data.</li>
                    <li>Choose a standard category. Clean taxonomies yield accurate forecast aggregations.</li>
                  </ul>
                </div>
                {INDUSTRY_CATEGORY_GUIDELINES[industry] && (
                  <div className="space-y-2">
                    <p className="t-label">Standard Categories</p>
                    <div className="flex flex-wrap gap-1.5">
                      {INDUSTRY_CATEGORY_GUIDELINES[industry].map((cat) => (
                        <span key={cat} className="rounded-lg border border-line bg-surface-2 px-2.5 py-1 text-xs font-medium text-content-muted">{cat}</span>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="space-y-2 rounded-xl border border-line bg-surface-2 p-4">
                  <p className="text-xs font-semibold text-content">Need a data template?</p>
                  <p className="text-xs text-content-subtle">Download our structured CSV spreadsheet to ensure formatting matches our parser rules.</p>
                  <Button variant="secondary" size="sm" className="w-full" icon={<Download size={13} aria-hidden="true" />} onClick={onDownloadTemplate}>
                    Download template CSV
                  </Button>
                </div>
                <div className="space-y-2">
                  <p className="t-label">File Columns Mapping</p>
                  <ul className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                    {requiredColumns.map((col) => (
                      <li key={col} className="flex items-center justify-between rounded-lg border border-line bg-surface-2 p-2 font-mono text-xs font-medium text-content">
                        <span>{col}</span>
                        <span className="rounded bg-accent-soft px-1.5 py-0.5 font-sans text-[10px] font-medium text-accent">Required</span>
                      </li>
                    ))}
                    {optionalColumns.map((col) => (
                      <li key={col} className="flex items-center justify-between rounded-lg border border-line p-2 font-mono text-xs text-content-muted">
                        <span>{col}</span>
                        <span className="font-sans text-[10px] font-medium text-content-subtle">Optional</span>
                      </li>
                    ))}
                  </ul>
                </div>
                {tip && (
                  <p className="flex items-start gap-2 rounded-lg border border-line bg-surface-2 p-3 text-xs leading-relaxed text-content-muted">
                    <Info size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-content-subtle" />
                    <span>{tip}</span>
                  </p>
                )}
              </>
            )}
          </div>

          {/* Workspace */}
          <div className="min-w-0 flex-1 space-y-4">
            {manual ? manualEntry.content : (
              <>
                {phase === "idle" && (
                  <FileDropzone
                    file={file}
                    onFile={(f) => { if (f) void processFile(f); else setFile(null); }}
                    accept=".csv,.xlsx,.xls"
                    label="Upload your inventory file"
                    hint="CSV or Excel (.xlsx, .xls)"
                  />
                )}

                {parseError && <ErrorNote>{parseError}</ErrorNote>}

                {phase === "preview" && parsed && validation && (
                  <>
                    <div className="flex items-center gap-3 rounded-xl border border-line px-4 py-3">
                      <FileSpreadsheet size={20} aria-hidden="true" className="shrink-0 text-content-subtle" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-content">{file?.name}</p>
                        <p className="mt-0.5 text-xs text-content-subtle">
                          {parsed.rows.length} rows detected · {validation.valid.length} valid · {validation.invalid.length} invalid
                        </p>
                      </div>
                      <Button variant="ghost" size="sm" onClick={reset}>Change file</Button>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                      <MetricTile label="Ready" value={validation.valid.length} provenance="recorded" tone="success" />
                      <MetricTile label="Skipped" value={validation.invalid.length} provenance="recorded" tone={validation.invalid.length > 0 ? "warning" : "default"} />
                      <MetricTile label="Total" value={parsed.rows.length} provenance="recorded" />
                    </div>

                    {parsed.rows.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="t-label">Preview (First 5 Rows)</p>
                        <DataTable
                          data={parsed.rows.slice(0, 5).map((row, index) => ({ index, row }))}
                          rowKey={(r) => String(r.index)}
                          density="compact"
                          caption="First rows of the chosen file"
                          columns={previewHeaders.map((h) => ({ key: h, header: h, render: (r: { row: ParsedRow }) => <span className="block max-w-[120px] truncate">{r.row[h] || "—"}</span> }))}
                        />
                      </div>
                    )}

                    {validation.invalid.length > 0 && (
                      <Disclosure tone="warning" open={showErrors} onToggle={() => setShowErrors((v) => !v)} label={`${validation.invalid.length} validation errors detected`}>
                        {validation.invalid.map((err, i) => (
                          <p key={i}><span className="font-mono font-semibold">Row {err.rowIndex}:</span> {err.reason}</p>
                        ))}
                      </Disclosure>
                    )}

                    {validation.valid.length === 0 && <ErrorNote>No valid rows found. Please fix columns or data and select another file.</ErrorNote>}
                  </>
                )}

                {phase === "importing" && <ProgressBar done={progress.done} total={progress.total} />}

                {phase === "done" && result && (
                  <>
                    <div className="flex flex-col items-center gap-2 py-3 text-center">
                      {result.failed === 0
                        ? <CheckCircle size={32} aria-hidden="true" className="text-emerald-600 dark:text-emerald-400" />
                        : <AlertCircle size={32} aria-hidden="true" className="text-amber-600 dark:text-amber-400" />}
                      <h3 className="t-section">{result.failed === 0 ? "Import Complete!" : "Import Finished with Errors"}</h3>
                      <p className="text-xs text-content-subtle">{result.created} of {result.created + result.skipped + result.failed} rows created.</p>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                      <MetricTile label="Created" value={result.created} provenance="recorded" tone="success" />
                      <MetricTile label="Skipped" value={result.skipped} provenance="recorded" />
                      <MetricTile label="Failed" value={result.failed} provenance="recorded" tone={result.failed > 0 ? "danger" : "default"} />
                    </div>

                    {result.errors.length > 0 && (
                      <Disclosure tone="danger" open={showErrors} onToggle={() => setShowErrors((v) => !v)} label={`${result.errors.length} rows encountered import errors`}>
                        {result.errors.map((err, i) => (
                          <p key={i}>
                            <span className="font-mono font-semibold">{err.row["name"] || err.row["sku_code"] || `Item ${i + 1}`}:</span> {err.reason}
                          </p>
                        ))}
                      </Disclosure>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
};

import { useCallback, useRef, useState } from "react";
import {
  Upload,
  FileSpreadsheet,
  Download,
  CheckCircle,
  XCircle,
  AlertCircle,
  X,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { ParsedRow, ParseResult, ValidationResult } from "@/utils/csvImport";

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
}

// ─── Sub-components ───────────────────────────────────────────────────────────

type Phase = "idle" | "preview" | "importing" | "done";

interface ProgressBarProps {
  done: number;
  total: number;
}
const ProgressBar = ({ done, total }: ProgressBarProps) => {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-xs text-slate-500 font-medium">
        <span>Importing…</span>
        <span>
          {done} / {total}
        </span>
      </div>
      <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-violet-500 to-indigo-500 rounded-full transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="text-center text-xs text-slate-400">{pct}% complete</div>
    </div>
  );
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
}: ImportModalProps) => {
  const [phase, setPhase] = useState<Phase>("idle");
  const [dragging, setDragging] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [result, setResult] = useState<ImportResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setPhase("idle");
    setDragging(false);
    setFile(null);
    setParsed(null);
    setValidation(null);
    setProgress({ done: 0, total: 0 });
    setResult(null);
    setParseError(null);
    setShowErrors(false);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const processFile = useCallback(
    async (f: File) => {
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
    },
    [onParse],
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const f = e.dataTransfer.files[0];
      if (f) processFile(f);
    },
    [processFile],
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) processFile(f);
    // reset input so same file can be re-selected
    e.target.value = "";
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
      setPhase("done");
    } catch (e) {
      setResult({
        created: 0,
        skipped: 0,
        failed: validation.valid.length,
        errors: [{ row: {}, reason: String(e) }],
      });
      setPhase("done");
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
        onClick={handleClose}
      />

      {/* Modal */}
      <div className="relative z-10 w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200/60 flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-violet-100 flex items-center justify-center">
              <FileSpreadsheet size={18} className="text-violet-600" />
            </div>
            <div>
              <h2 className="font-semibold text-slate-800 text-base">{title}</h2>
              <p className="text-xs text-slate-400 mt-0.5">{description}</p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto flex-1 p-6 space-y-5">
          {/* ── IDLE / DROP ZONE ── */}
          {(phase === "idle" || phase === "preview") && (
            <>
              {/* Template download */}
              <div className="flex items-center justify-between rounded-xl bg-slate-50 border border-slate-200/80 px-4 py-3">
                <div>
                  <div className="text-sm font-semibold text-slate-700">Need a template?</div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    Download our sample CSV to see the expected format
                  </div>
                </div>
                <button
                  onClick={onDownloadTemplate}
                  className="flex items-center gap-1.5 text-xs font-semibold text-violet-600 hover:text-violet-700 transition-colors"
                >
                  <Download size={13} />
                  Download template
                </button>
              </div>

              {/* Column hint */}
              <div className="rounded-xl bg-indigo-50/60 border border-indigo-100 px-4 py-3 space-y-1.5">
                <div className="text-xs font-semibold text-indigo-700 uppercase tracking-wide">
                  Expected columns
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {requiredColumns.map((c) => (
                    <span
                      key={c}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-700 text-xs font-mono font-medium"
                    >
                      {c}
                      <span className="text-indigo-400 text-[9px] font-sans font-semibold uppercase">req</span>
                    </span>
                  ))}
                  {optionalColumns.map((c) => (
                    <span
                      key={c}
                      className="inline-flex px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 text-xs font-mono"
                    >
                      {c}
                    </span>
                  ))}
                </div>
                {tip && <p className="text-xs text-slate-500 mt-1">{tip}</p>}
              </div>
            </>
          )}

          {/* ── PHASE: IDLE ── */}
          {phase === "idle" && (
            <div
              onDrop={handleDrop}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onClick={() => inputRef.current?.click()}
              className={`border-2 border-dashed rounded-2xl p-10 flex flex-col items-center justify-center gap-3 cursor-pointer transition-all duration-200 ${
                dragging
                  ? "border-violet-400 bg-violet-50/60 scale-[1.01]"
                  : "border-slate-200 hover:border-violet-300 hover:bg-violet-50/30"
              }`}
            >
              <div className="h-14 w-14 rounded-2xl bg-violet-100 flex items-center justify-center">
                <Upload size={24} className="text-violet-500" />
              </div>
              <div className="text-center">
                <div className="font-semibold text-slate-700">
                  {dragging ? "Drop it!" : "Drop your file here"}
                </div>
                <div className="text-sm text-slate-400 mt-1">
                  or <span className="text-violet-600 font-medium">click to browse</span> — CSV or Excel (.xlsx)
                </div>
              </div>
              <input
                ref={inputRef}
                type="file"
                accept=".csv,.xlsx,.xls"
                className="hidden"
                onChange={handleFileChange}
              />
            </div>
          )}

          {parseError && (
            <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
              <XCircle size={16} className="mt-0.5 shrink-0" />
              {parseError}
            </div>
          )}

          {/* ── PHASE: PREVIEW ── */}
          {phase === "preview" && parsed && validation && (
            <div className="space-y-4">
              {/* File info */}
              <div className="flex items-center gap-3 rounded-xl bg-slate-50 border border-slate-200/80 px-4 py-3">
                <FileSpreadsheet size={18} className="text-slate-400" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-slate-700 truncate">{file?.name}</div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {parsed.rows.length} rows detected · {validation.valid.length} valid ·{" "}
                    {validation.invalid.length} invalid
                  </div>
                </div>
                <button
                  onClick={reset}
                  className="text-xs text-slate-400 hover:text-slate-600 font-medium transition-colors"
                >
                  Change file
                </button>
              </div>

              {/* Summary badges */}
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl bg-emerald-50 border border-emerald-100 p-3 text-center">
                  <div className="text-2xl font-bold text-emerald-600">{validation.valid.length}</div>
                  <div className="text-xs text-emerald-500 font-medium mt-0.5">Will be imported</div>
                </div>
                <div className="rounded-xl bg-amber-50 border border-amber-100 p-3 text-center">
                  <div className="text-2xl font-bold text-amber-600">{validation.invalid.length}</div>
                  <div className="text-xs text-amber-500 font-medium mt-0.5">Validation errors</div>
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-center">
                  <div className="text-2xl font-bold text-slate-600">{parsed.rows.length}</div>
                  <div className="text-xs text-slate-500 font-medium mt-0.5">Total rows</div>
                </div>
              </div>

              {/* Preview table */}
              {parsed.rows.length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">
                    Preview (first 5 rows)
                  </div>
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200">
                        <tr>
                          {parsed.headers.slice(0, 6).map((h) => (
                            <th
                              key={h}
                              className="px-3 py-2 text-left font-semibold text-slate-500 font-mono"
                            >
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {parsed.rows.slice(0, 5).map((row, i) => (
                          <tr key={i} className="hover:bg-slate-50/60">
                            {parsed.headers.slice(0, 6).map((h) => (
                              <td key={h} className="px-3 py-2 text-slate-600 max-w-[120px] truncate">
                                {row[h] || <span className="text-slate-300">—</span>}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Validation errors */}
              {validation.invalid.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/60 overflow-hidden">
                  <button
                    onClick={() => setShowErrors((v) => !v)}
                    className="w-full flex items-center justify-between px-4 py-3 text-sm font-semibold text-amber-700"
                  >
                    <div className="flex items-center gap-2">
                      <AlertCircle size={15} />
                      {validation.invalid.length} rows will be skipped
                    </div>
                    {showErrors ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                  </button>
                  {showErrors && (
                    <div className="px-4 pb-3 space-y-1 max-h-40 overflow-y-auto">
                      {validation.invalid.map((err, i) => (
                        <div key={i} className="text-xs text-amber-700">
                          <span className="font-mono font-semibold">Row {err.rowIndex}:</span>{" "}
                          {err.reason}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {validation.valid.length === 0 && (
                <div className="flex items-center gap-2 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
                  <XCircle size={15} />
                  No valid rows to import. Fix the validation errors and try again.
                </div>
              )}
            </div>
          )}

          {/* ── PHASE: IMPORTING ── */}
          {phase === "importing" && (
            <div className="py-6">
              <ProgressBar done={progress.done} total={progress.total} />
            </div>
          )}

          {/* ── PHASE: DONE ── */}
          {phase === "done" && result && (
            <div className="space-y-4">
              <div className="flex flex-col items-center gap-3 py-4">
                {result.failed === 0 ? (
                  <div className="h-16 w-16 rounded-full bg-emerald-100 flex items-center justify-center">
                    <CheckCircle size={32} className="text-emerald-500" />
                  </div>
                ) : (
                  <div className="h-16 w-16 rounded-full bg-amber-100 flex items-center justify-center">
                    <AlertCircle size={32} className="text-amber-500" />
                  </div>
                )}
                <div className="text-center">
                  <div className="font-semibold text-slate-800 text-lg">
                    {result.failed === 0 ? "Import complete!" : "Import finished with errors"}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl bg-emerald-50 border border-emerald-100 p-3 text-center">
                  <div className="text-2xl font-bold text-emerald-600">{result.created}</div>
                  <div className="text-xs text-emerald-500 font-medium mt-0.5">Created</div>
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-center">
                  <div className="text-2xl font-bold text-slate-500">{result.skipped}</div>
                  <div className="text-xs text-slate-400 font-medium mt-0.5">Skipped (dupes)</div>
                </div>
                <div className="rounded-xl bg-red-50 border border-red-100 p-3 text-center">
                  <div className="text-2xl font-bold text-red-500">{result.failed}</div>
                  <div className="text-xs text-red-400 font-medium mt-0.5">Failed</div>
                </div>
              </div>

              {result.errors.length > 0 && (
                <div className="rounded-xl border border-red-200 bg-red-50/60 overflow-hidden">
                  <button
                    onClick={() => setShowErrors((v) => !v)}
                    className="w-full flex items-center justify-between px-4 py-3 text-sm font-semibold text-red-700"
                  >
                    <div className="flex items-center gap-2">
                      <XCircle size={15} />
                      View {result.errors.length} error{result.errors.length !== 1 ? "s" : ""}
                    </div>
                    {showErrors ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                  </button>
                  {showErrors && (
                    <div className="px-4 pb-3 space-y-1 max-h-40 overflow-y-auto">
                      {result.errors.map((err, i) => (
                        <div key={i} className="text-xs text-red-700">
                          <span className="font-mono font-semibold">{err.row["name"] || err.row["sku_code"] || `Item ${i + 1}`}:</span>{" "}
                          {err.reason}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-100">
          {phase === "done" ? (
            <Button onClick={handleClose}>Close</Button>
          ) : (
            <>
              <Button variant="secondary" onClick={handleClose} disabled={phase === "importing"}>
                Cancel
              </Button>
              {phase === "preview" && (
                <Button
                  onClick={handleImport}
                  disabled={!validation || validation.valid.length === 0}
                  icon={<Upload size={14} />}
                >
                  Import {validation?.valid.length ?? 0} rows
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

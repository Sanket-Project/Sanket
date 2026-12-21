import clsx from "clsx";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { AlertCircle, CheckCircle, Info, XCircle } from "@/components/ui/icons";
import type { ImportSummary, Outcome, OutcomeCounts } from "./importOutcome";

const HEADLINE: Record<Outcome, string> = {
  complete: "Import complete",
  partial: "Imported, with some rows left out",
  nothing_new: "Nothing new to import",
  failed: "Nothing was imported",
};

const EXPLAIN: Record<Outcome, string> = {
  complete: "Every row in the file was saved.",
  partial: "The rows below were not saved. Everything else was.",
  nothing_new: "Every row in this file is already in SANKET.",
  failed: "No records were saved. Fix the file and import it again.",
};

const ICON: Record<Outcome, { Icon: typeof CheckCircle; tone: string }> = {
  complete: { Icon: CheckCircle, tone: "text-emerald-600 dark:text-emerald-400" },
  partial: { Icon: AlertCircle, tone: "text-amber-600 dark:text-amber-400" },
  nothing_new: { Icon: Info, tone: "text-sky-600 dark:text-sky-400" },
  failed: { Icon: XCircle, tone: "text-rose-600 dark:text-rose-400" },
};

const DEFAULT_LABELS: Record<keyof OutcomeCounts, string> = {
  created: "Created", updated: "Updated", unchanged: "Already imported", skipped: "Rows skipped", failed: "Failed rows", productsCreated: "New products",
};
const n = (value: number | undefined) => value ?? 0;
const ORDER: (keyof OutcomeCounts)[] = ["productsCreated", "created", "updated", "unchanged", "skipped", "failed"];

/** The result of one finished import: what happened, the counts, and what was left out. */
export function ImportOutcomeView({ summary }: { summary: ImportSummary }) {
  const { Icon, tone } = ICON[summary.outcome];
  const shown = ORDER.filter((key) => key === "created" ? summary.outcome !== "failed" : (summary.counts[key] ?? 0) > 0);
  return (
    <div className="space-y-4 text-sm">
      <div className="flex items-start gap-3">
        <Icon size={28} aria-hidden="true" className={clsx("shrink-0", tone)} />
        <p className="pt-1 text-content-muted">{summary.outcome === "complete" && n(summary.excluded) > 0 ? "Every row you kept was saved." : EXPLAIN[summary.outcome]}</p>
      </div>
      {shown.length > 0 && (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {shown.map((key) => (
            <div key={key} className="rounded-xl border border-line bg-surface-2 p-3">
              <dt className="t-label">{summary.labels[key] ?? DEFAULT_LABELS[key]}</dt>
              <dd className="t-card mt-1 font-mono tabular-nums">{(summary.counts[key] ?? 0).toLocaleString()}</dd>
            </div>
          ))}
        </dl>
      )}
      {summary.notes.map((note) => <p key={note} className="text-xs text-content-muted">{note}</p>)}
      {summary.errors.length > 0 && (
        <section aria-label="Rows that were not imported" className="space-y-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
          <p className="font-semibold">{summary.outcome === "failed" ? "Why nothing was imported" : `Not imported (${summary.errors.length}${summary.errors.length >= 50 ? "+" : ""})`}</p>
          <ul className="max-h-40 space-y-1 overflow-y-auto">{summary.errors.map((error, i) => <li key={i}>{error}</li>)}</ul>
        </section>
      )}
      {summary.warnings.length > 0 && (
        <ul className="space-y-1 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
          {summary.warnings.map((warning, i) => <li key={i}>{warning}</li>)}
        </ul>
      )}
    </div>
  );
}

/** Shown after an import finishes; the only way out is the one button, which hands control back. */
export function ImportOutcomeModal({ summary, onDone }: { summary: ImportSummary; onDone: () => void }) {
  return (
    <Modal open onClose={onDone} title={HEADLINE[summary.outcome]} size="md"
      footer={<Button onClick={onDone}>{summary.outcome === "failed" ? "OK" : "Done"}</Button>}>
      <ImportOutcomeView summary={summary} />
    </Modal>
  );
}

export { HEADLINE as IMPORT_HEADLINE };

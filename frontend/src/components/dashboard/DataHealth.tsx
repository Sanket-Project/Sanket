import clsx from "clsx";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { ArrowRight, ShieldCheck } from "@/components/ui/icons";
import { Card } from "@/components/ui/Card";

interface Props {
  /** Data-quality issues found; undefined while the check is still running. */
  warnings?: number;
  qualityFailed: boolean;
  confidenceFailed: boolean;
  lowConfidenceSkus: number;
  criticalIssues: number;
  leadTimeAssumed: number;
  className?: string;
  /** 3 when the card sits inside a section that already has an h2. */
  headingLevel?: 2 | 3;
}

const tone = { neutral: "text-accent", warning: "text-amber-700 dark:text-amber-300", danger: "text-rose-700 dark:text-rose-300" };

function Row({ to, kind = "neutral", children }: { to: string; kind?: keyof typeof tone; children: ReactNode }) {
  return (
    <li className="min-w-0">
      <Link to={to} className={clsx("focus-ring flex h-full items-center justify-between gap-3 rounded-xl border border-line px-3 py-2.5 text-sm font-semibold underline-offset-2 hover:underline", tone[kind])}>
        <span>{children}</span><ArrowRight size={13} aria-hidden="true" className="shrink-0" />
      </Link>
    </li>
  );
}

/** What the confidence and warning figures are made of, each opening the screen that explains it. */
export function DataHealth({ warnings, qualityFailed, confidenceFailed, lowConfidenceSkus, criticalIssues, leadTimeAssumed, className, headingLevel = 2 }: Props) {
  return (
    <Card icon={<ShieldCheck size={17} aria-hidden="true" />} hue="olive" as="section" headingLevel={headingLevel} title="Data health" description="Confidence is a data-quality heuristic, not a held-out accuracy score." className={clsx("flex flex-col", className)}>
      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <Row to="/workspace/data-quality">
          Data warnings: <span data-testid="summary-data-warnings">{qualityFailed ? "Unavailable" : warnings == null ? "Checking…" : warnings}</span>
        </Row>
        {confidenceFailed && <Row to="/workspace/forecasts">Data readiness unavailable</Row>}
        {lowConfidenceSkus > 0 && <Row to="/workspace/forecasts" kind="warning">{lowConfidenceSkus} low-confidence SKU{lowConfidenceSkus === 1 ? "" : "s"}</Row>}
        {criticalIssues > 0 && <Row to="/workspace/data-quality" kind="danger">{criticalIssues} critical data issue{criticalIssues === 1 ? "" : "s"}</Row>}
        {leadTimeAssumed > 0 && <Row to="/workspace/inventory" kind="warning">{leadTimeAssumed} SKU{leadTimeAssumed === 1 ? " uses" : "s use"} an assumed lead time</Row>}
      </ul>
      {qualityFailed && <p className="mt-4 text-xs text-content-muted">Data-quality check failed. Refresh brief to retry.</p>}
    </Card>
  );
}

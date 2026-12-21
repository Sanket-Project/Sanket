import { useId, type ReactNode } from "react";
import { fmtNumber } from "@/utils/format";

export type HeroState = "ready" | "loading" | "generating" | "failed" | "unavailable" | "empty";
export interface HeroFact { label: string; value: ReactNode | null; note?: ReactNode; icon?: ReactNode }
export interface ForecastHeroProps {
  variant?: "forecast" | "scenario";
  /** Never assumed: "Source not recorded" when the saved run does not say. */
  sourceLabel: string;
  badge?: ReactNode;
  meta?: ReactNode;
  state: HeroState;
  /** The sentence shown instead of the headline when not ready. */
  stateTitle?: string;
  stateReason?: ReactNode;
  units?: number;
  weeks?: number;
  lede?: ReactNode;
  chart?: ReactNode;
  facts: HeroFact[];
  primaryAction?: ReactNode;
  secondaryAction?: ReactNode;
  status?: ReactNode;
  /** A control pinned to the right of the top line, e.g. Refresh brief. */
  action?: ReactNode;
  notice?: ReactNode;
  headingLevel?: 2 | 3;
}

const DEFAULT_TITLE: Record<Exclude<HeroState, "ready">, string> = {
  loading: "Reading the saved forecast…",
  generating: "Your forecast is being made",
  failed: "The forecast could not be loaded",
  unavailable: "Forecast unavailable",
  empty: "No forecast yet",
};

/** The headline forecast (spec §8). Outside the ready state it shows a sentence, never a number. */
export function ForecastHero({
  variant = "forecast", sourceLabel, badge, meta, state, stateTitle, stateReason, units, weeks, lede, chart, facts,
  primaryAction, secondaryAction, status, action, notice, headingLevel = 3,
}: ForecastHeroProps) {
  const headingId = useId();
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const ready = state === "ready" && typeof units === "number" && Number.isFinite(units) && typeof weeks === "number" && weeks > 0;
  const span = `${weeks} week${weeks === 1 ? "" : "s"}`;
  return (
    <div data-forecast-hero data-state={ready ? "ready" : state} className="min-w-0 rounded-[20px] p-2.5 surface-glass lg:p-3">
      <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1fr)_220px]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs font-medium text-content-muted">
              <span className="rounded-full bg-accent-soft px-2 py-0.5 font-semibold text-accent">{sourceLabel}</span>
              {badge}
              {meta && <span>{meta}</span>}
            </p>
            {action && <div className="shrink-0">{action}</div>}
          </div>
          <Heading id={headingId} className="mt-1 font-heading text-2xl font-semibold leading-tight text-content">
            {ready
              ? <>About <span className="tabular-nums text-accent">{fmtNumber(Math.round(units))} units</span>{variant === "scenario" ? ` in the next ${span} if recent trends hold` : ` will sell in the next ${span}`}</>
              : stateTitle ?? DEFAULT_TITLE[state === "ready" ? "unavailable" : state]}
          </Heading>
          {ready
            ? lede && <div className="mt-1 text-sm text-content-muted">{lede}</div>
            : stateReason && <p role={state === "failed" ? "alert" : undefined} className="mt-1 text-sm text-content-muted">{stateReason}</p>}
          {notice && <div className="mt-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-content">{notice}</div>}
          {status && <div className="mt-1.5 space-y-1">{status}</div>}
          {ready && chart && <div className="mt-2 min-w-0">{chart}</div>}
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <dl className="contents">
            {facts.map((fact) => (
              <div key={fact.label} className="metric-card rounded-xl border border-line bg-surface/50 px-2 py-1.5">
                <dt className="flex items-center gap-2 text-xs text-content-subtle">
                  {fact.icon && <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg tone-soft tone-icon">{fact.icon}</span>}
                  {fact.label}
                </dt>
                <dd className="mt-0.5 font-heading text-base font-semibold tabular-nums text-content">{ready && fact.value != null ? fact.value : "—"}</dd>
                {/* Outside the ready state the headline says why; a note about a value that is not shown would read as nonsense. */}
                {ready && fact.note && <dd className="text-xs text-content-muted">{fact.note}</dd>}
              </div>
            ))}
          </dl>
          {(primaryAction || secondaryAction) && <div className="mt-auto flex flex-col gap-2 pt-1">{primaryAction}{secondaryAction}</div>}
        </div>
      </div>
    </div>
  );
}

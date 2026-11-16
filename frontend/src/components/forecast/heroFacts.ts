import type { HeroFact } from "./ForecastHero";
import { sourceLabel } from "@/components/charts/forecastAggregate";
import { fmtNumber } from "@/utils/format";

/**
 * "How sure we are" for a forecast headline. Loading, failed and genuinely empty
 * are three different answers; none of them is presented as another.
 */
export function confidenceFact({ isPending, isError, skus }: {
  isPending: boolean;
  isError: boolean;
  skus: Array<{ band: string }>;
}): HeroFact {
  const label = "How sure we are";
  if (isError) return { label, value: "Unavailable", note: "Confidence could not be loaded" };
  if (isPending) return { label, value: null, note: "Checking confidence…" };
  if (!skus.length) return { label, value: null, note: "No confidence scores yet" };
  const confident = skus.filter((s) => s.band === "high" || s.band === "moderate").length;
  return { label, value: `${fmtNumber(confident)} of ${fmtNumber(skus.length)} SKUs`, note: "have a confident forecast" };
}

/**
 * The source pill. With a saved run it names that run's own source (never assumed);
 * without one it says why there is nothing to name, rather than "not recorded".
 */
export function runSourceLabel(run: { source?: string | null } | null | undefined, { isPending, isError }: { isPending: boolean; isError: boolean }): string {
  if (run) return sourceLabel(run.source);
  if (isError) return "Source unavailable";
  if (isPending) return "Checking…";
  return "No saved forecast";
}

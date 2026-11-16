import type { HeroFact } from "./ForecastHero";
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

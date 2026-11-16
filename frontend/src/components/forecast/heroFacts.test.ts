import { describe, expect, it } from "vitest";
import { confidenceFact, runSourceLabel } from "./heroFacts";

const sku = (band: string) => ({ band });

describe("the How sure we are fact", () => {
  it("counts SKUs with a high or moderate confidence band", () => {
    expect(confidenceFact({ isPending: false, isError: false, skus: [sku("high"), sku("moderate"), sku("low")] }))
      .toEqual({ label: "How sure we are", value: "2 of 3 SKUs", note: "have a confident forecast" });
  });

  it("says it is still checking while confidence loads, never that there are no scores", () => {
    expect(confidenceFact({ isPending: true, isError: false, skus: [] }))
      .toEqual({ label: "How sure we are", value: null, note: "Checking confidence…" });
  });

  it("says unavailable when confidence fails to load", () => {
    expect(confidenceFact({ isPending: false, isError: true, skus: [] }))
      .toEqual({ label: "How sure we are", value: "Unavailable", note: "Confidence could not be loaded" });
  });

  it("says there are no scores only when the request succeeded with none", () => {
    expect(confidenceFact({ isPending: false, isError: false, skus: [] }))
      .toEqual({ label: "How sure we are", value: null, note: "No confidence scores yet" });
  });
});

describe("the source pill", () => {
  it("names the saved run's own source", () => {
    expect(runSourceLabel({ source: "chronos_zero_shot" }, { isPending: false, isError: false })).toBe("Chronos zero-shot");
    expect(runSourceLabel({}, { isPending: false, isError: false })).toBe("Source not recorded");
  });

  it("does not say a source was not recorded when there is no run to read", () => {
    expect(runSourceLabel(null, { isPending: false, isError: true })).toBe("Source unavailable");
    expect(runSourceLabel(null, { isPending: true, isError: false })).toBe("Checking…");
    expect(runSourceLabel(null, { isPending: false, isError: false })).toBe("No saved forecast");
  });
});

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ReleaseOverview } from "@/api/releaseAdmin";
import { OverviewView } from "./Views";

const overview = (releaseWorker: string): ReleaseOverview => ({
  environment: "development", build_version: "dev", observed_at: "2026-12-01T10:00:00Z",
  scope: { tenant_id: "t1", industry: "fashion" },
  services: [
    { name: "Forecast worker", status: "ready", observed_at: "2026-12-01T10:00:00Z", scope: "environment" },
    { name: "Release worker", status: releaseWorker, observed_at: "2026-12-01T10:00:00Z", scope: "environment" },
  ],
  queue: { queued: 1, running: 0, failed: 0 },
  freshness: { history_through: "2026-11-30", sku_count: 10, availability_rows: 0, history_rows: 100 },
  active_version: null, previous_version: null, fallback: "Chronos-2",
});

describe("Release admin overview", () => {
  it("says what a stopped release worker means for the person reading it", () => {
    render(<OverviewView data={overview("unavailable")} openJobs={vi.fn()} />);
    expect(screen.getByRole("note")).toHaveTextContent(
      "The release worker is not running, so training and evaluation jobs wait in the queue. Forecasts are not affected.",
    );
  });

  it("stays quiet while the release worker is running", () => {
    render(<OverviewView data={overview("ready")} openJobs={vi.fn()} />);
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });
});

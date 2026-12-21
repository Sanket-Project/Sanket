import { screen, within } from "@testing-library/react";
import { expect, it } from "vitest";
import { renderAdmin } from "@/components/admin/testUtils";
import { detail, profile, summary } from "./fixtures";
import { OverviewTab } from "./OverviewTab";

it("shows the profile, health and summary figures with when they were read", () => {
  renderAdmin(<OverviewTab detail={detail()} />);
  const profileList = screen.getByRole("region", { name: "Profile" });
  expect(within(profileList).getByText("acme-apparel")).toBeInTheDocument();
  expect(within(profileList).getByText("3 Oct 2026, 09:30 UTC")).toBeInTheDocument();
  expect(screen.getByText("Healthy")).toBeInTheDocument();
  expect(screen.getByText("Users")).toBeInTheDocument();
  expect(screen.getByText("3 of 10")).toBeInTheDocument();
  expect(screen.getByText("120 of 500")).toBeInTheDocument();
  expect(screen.getByText("Native Chronos\u20112")).toBeInTheDocument();
  expect(screen.getByText("As of 14:05 UTC")).toBeInTheDocument();
});

it("keeps the profile when the summary is unavailable", () => {
  renderAdmin(
    <OverviewTab
      detail={detail({ summary: null, summary_unavailable_reason: "The read role did not answer.", observed_at: null })}
    />,
  );
  expect(screen.getByText("Customer summary")).toBeInTheDocument();
  expect(screen.getByText("The read role did not answer.")).toBeInTheDocument();
  expect(within(screen.getByRole("region", { name: "Profile" })).getByText("acme-apparel")).toBeInTheDocument();
  expect(screen.queryByText(/^As of/)).not.toBeInTheDocument();
});

it("shows None yet for a customer with no data", () => {
  renderAdmin(
    <OverviewTab
      detail={detail({
        profile: profile({ max_skus: null, max_users: null, onboarding_status: null, onboarding_completed_at: null }),
        summary: summary({
          users_active: 0,
          active_skus: 0,
          last_login_at: null,
          last_sale_at: null,
          last_forecast_at: null,
          model_status: "none",
          plan_name: null,
          badge: { level: "yellow", label: "Needs a look", reasons: [{ code: "no_plan", text: "No active plan or trial" }] },
        }),
      })}
    />,
  );
  expect(screen.getByText("No active plan or trial")).toBeInTheDocument();
  expect(screen.getAllByText("0 of no limit")).toHaveLength(2); // users and SKUs, limits from the profile
  expect(screen.getAllByText("None yet").length).toBeGreaterThanOrEqual(3);
  expect(screen.getByText("No forecast yet")).toBeInTheDocument();
});

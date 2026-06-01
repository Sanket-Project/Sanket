import { apiClient } from "@/api/client";
import type { IndustryCode, IndustryContext, OverviewKPIs } from "@/types/api";

export const industryApi = {
  context: () =>
    apiClient.get<IndustryContext>("/industry/context").then((r) => r.data),
  available: () =>
    apiClient
      .get<Record<string, { display_name: string; default_horizon_weeks: number; audit_level: string }>>(
        "/industry/available",
      )
      .then((r) => r.data),
  overview: (industry: IndustryCode) =>
    apiClient.get<OverviewKPIs>(`/${industry}/overview`).then((r) => r.data),
};

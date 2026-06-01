import { mlClient } from "@/api/client";
import type { ForecastResponse, IndustryCode } from "@/types/api";

export interface ForecastRequestBody {
  tenant_id: string;
  industry: IndustryCode;
  horizon: number;
  artifact_path?: string;
}

export const forecastsApi = {
  generate: (body: ForecastRequestBody) =>
    mlClient.post<ForecastResponse>("/forecast", body).then((r) => r.data),
  health: () => mlClient.get<{ status: string }>("/health").then((r) => r.data),
};

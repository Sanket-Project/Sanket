import { apiClient } from "./client";
import type { HybridForecast, HybridForecastRequest } from "@/types/api";

export const hybridForecastApi = {
  run: (body: HybridForecastRequest) =>
    apiClient
      .post<HybridForecast>("/forecast/hybrid", body)
      .then((r) => r.data),
};

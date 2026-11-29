import { apiClient } from "@/api/client";
import type { IndustryCode } from "@/types/api";

export interface AccessRequest {
  name: string;
  email: string;
  company: string;
  industry: IndustryCode;
  message?: string;
}

export const leadsApi = {
  /** Public. Stores a lead for the SANKET team; it does not create an account. */
  requestAccess: (body: AccessRequest) =>
    apiClient
      .post<{ received: boolean }>("/demo-requests", { ...body, source: "request_access" })
      .then((r) => r.data),
};

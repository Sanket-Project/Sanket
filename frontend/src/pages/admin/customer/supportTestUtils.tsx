import type { ReactElement } from "react";
import type { SupportSession } from "@/api/admin";
import { SupportContext, type SupportState } from "@/components/admin/supportSession";
import { TENANT_ID } from "./fixtures";

export const activeSession: SupportSession = {
  session_id: "55555555-5555-4555-8555-555555555555",
  tenant_id: TENANT_ID,
  reason: "Customer reported missing SKUs after import",
  expires_at: "2099-01-01T00:00:00Z",
};

/** Wraps a tab in the support state the customer page would give it. */
export function withSupport(ui: ReactElement, state: Partial<SupportState> = {}) {
  const value: SupportState = {
    tenantId: TENANT_ID,
    workspaceName: "Acme Apparel",
    session: null,
    canOpen: true,
    showForm: () => {},
    ...state,
  };
  return <SupportContext.Provider value={value}>{ui}</SupportContext.Provider>;
}

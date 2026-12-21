import { createContext, useContext } from "react";
import type { QueryClient, Query } from "@tanstack/react-query";
import { adminKeys, type CustomerTab, type SupportSession } from "@/api/admin";

/** Reads that need the caller's own active support session (🔒 in the spec). */
export const GATED_TABS: ReadonlySet<CustomerTab> = new Set<CustomerTab>([
  "quality",
  "skus",
  "imports",
  "integration_error",
  "audit_entry",
]);

/** Matches every gated query for one customer, whatever its params. */
export function isGatedQuery(tenantId: string) {
  return ({ queryKey }: Pick<Query, "queryKey">) =>
    queryKey[0] === "admin" &&
    queryKey[1] === "customer" &&
    queryKey[2] === tenantId &&
    GATED_TABS.has(queryKey[3] as CustomerTab);
}

/**
 * After a session ends or expires: re-ask the server whether one is active, and drop every
 * gated answer. Resetting (not invalidating) clears the data, so no panel keeps showing
 * what the session unlocked while its refetch is refused.
 */
export function forgetGatedData(client: QueryClient, tenantId: string) {
  void client.invalidateQueries({ queryKey: adminKeys.support(tenantId) });
  void client.resetQueries({ predicate: isGatedQuery(tenantId) });
}

export interface SupportState {
  tenantId: string | null;
  workspaceName: string;
  /** The caller's own active session for this customer, as the server last said. */
  session: SupportSession | null;
  /** Whether the caller's role holds support:open. */
  canOpen: boolean;
  /** Opens the page's support session form and moves focus to it. */
  showForm: () => void;
}

export const SupportContext = createContext<SupportState>({
  tenantId: null,
  workspaceName: "",
  session: null,
  canOpen: false,
  showForm: () => {},
});

export function useSupport(): SupportState {
  return useContext(SupportContext);
}

import { createContext, useContext } from "react";
import type { AdminMe } from "@/api/admin";

export const AdminPrincipalContext = createContext<AdminMe | null>(null);

/** The operator AdminRoute verified with GET /admin/me. */
export function useAdminPrincipal(): AdminMe {
  const principal = useContext(AdminPrincipalContext);
  if (!principal) throw new Error("useAdminPrincipal must be used inside AdminRoute");
  return principal;
}

import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { adminApi, adminKeys } from "@/api/admin";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { NotFoundPage } from "@/pages/NotFound";
import { useAuthStore } from "@/stores/auth";
import { AdminPrincipalContext } from "./principal";

/**
 * Presentation only: the backend's require_platform_admin is the boundary.
 * A non-operator sees the standard 404, so the console is never advertised.
 */
export function AdminRoute({ children }: { children: ReactNode }) {
  const ready = useAuthStore((state) => state.ready);
  const signedIn = useAuthStore((state) => state.isAuthenticated);
  const location = useLocation();
  const me = useQuery({
    queryKey: adminKeys.me,
    queryFn: ({ signal }) => adminApi.me(signal),
    enabled: ready && signedIn,
    retry: false,
    staleTime: 30_000,
  });

  if (!ready) return <LoadingState label="Checking your session" />;
  if (!signedIn) return <Navigate to="/admin/login" replace state={{ from: location.pathname }} />;
  if (me.isPending) return <LoadingState label="Checking console access" />;
  if (me.isError) {
    if (isAxiosError(me.error) && me.error.response?.status === 404) return <NotFoundPage />;
    return (
      <ErrorState
        title="Couldn't check console access"
        message="The server did not answer. Try again in a moment."
        onRetry={() => void me.refetch()}
        retryLabel="Retry access check"
      />
    );
  }
  if (me.data.mfa_required && !me.data.mfa_satisfied && location.pathname !== "/admin/security") {
    return <Navigate to="/admin/security" replace />;
  }
  return <AdminPrincipalContext.Provider value={me.data}>{children}</AdminPrincipalContext.Provider>;
}

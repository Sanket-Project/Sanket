import type { ReactNode } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { classifyAdminError } from "@/api/admin";
import { ErrorState, QueryBoundary, UnavailableState } from "@/components/ui/StateViews";

export const SUPPORT_NEEDED = "Open a support session to see this.";

/** "Customers" → "customers", but "API latency" keeps its acronym. */
function inSentence(title: string): string {
  if (title.length > 1 && title[1] === title[1].toUpperCase() && title[1] !== title[1].toLowerCase()) {
    return title;
  }
  return title.charAt(0).toLowerCase() + title.slice(1);
}

/**
 * QueryBoundary for console reads: a missing read role, a needed support session and
 * every other failure each get their own honest state.
 */
export function AdminQuery<T>({ query, title, isEmpty, empty, loading, onSupportRequired, children }: {
  query: UseQueryResult<T>;
  title: string;
  isEmpty?: (data: T) => boolean;
  empty?: ReactNode;
  loading?: ReactNode;
  onSupportRequired?: () => ReactNode;
  children: (data: T) => ReactNode;
}) {
  const failure = query.isError ? classifyAdminError(query.error) : null;
  // Cached data normally stays on screen through a failed refresh, but not data a support
  // session unlocked: once the server says the session is gone, that data must go too.
  if (failure && (query.data === undefined || failure.kind === "support_session_required")) {
    const retry = () => void query.refetch();
    switch (failure.kind) {
      case "unavailable":
        return <UnavailableState title={title} reason={failure.reason} />;
      case "support_session_required":
        return <>{onSupportRequired?.() ?? <p className="t-body py-6 text-center">{SUPPORT_NEEDED}</p>}</>;
      case "mfa_required":
        return (
          <ErrorState
            title={`Couldn't load ${inSentence(title)}`}
            message="Multi-factor authentication is required."
          />
        );
      case "not_found":
        return (
          <ErrorState
            title={`Couldn't load ${inSentence(title)}`}
            message="This was not found. It may have been removed."
          />
        );
      default:
        return (
          <ErrorState title={`Couldn't load ${inSentence(title)}`} message={failure.message} onRetry={retry} />
        );
    }
  }
  return (
    <QueryBoundary
      query={query}
      loading={loading}
      isEmpty={isEmpty}
      empty={empty}
      errorTitle={`Couldn't load ${inSentence(title)}`}
    >
      {children}
    </QueryBoundary>
  );
}

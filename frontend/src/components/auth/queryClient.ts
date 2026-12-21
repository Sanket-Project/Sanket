import { QueryClient } from "@tanstack/react-query";

/** App-wide query defaults; one client is created per signed-in identity. */
export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: (count, err) => {
          const response = (err as { response?: { status?: number; data?: { reason?: unknown } } })?.response;
          const status = response?.status;
          if (status && status < 500 && status !== 408) return false;
          // A 503 that names its reason (a setting not configured) will not change in a second.
          if (status === 503 && response?.data?.reason) return false;
          return count < 2;
        },
        staleTime: 30_000,
        refetchOnWindowFocus: false,
      },
    },
  });
}

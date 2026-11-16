import { useEffect, useState } from "react";
import { catalogApi, type CatalogSearchResult } from "@/api/products";

export interface CatalogSearchState { status: "idle" | "loading" | "error" | "done"; result: CatalogSearchResult | null }

/** Debounced, abortable SKU and product search. Fewer than 2 characters never sends a request. */
export function useCatalogSearch(query: string, delay = 200): CatalogSearchState {
  const term = query.trim();
  const [state, setState] = useState<CatalogSearchState>({ status: "idle", result: null });
  useEffect(() => {
    if (term.length < 2) { setState({ status: "idle", result: null }); return; }
    const controller = new AbortController();
    setState({ status: "loading", result: null });
    const timer = window.setTimeout(() => {
      catalogApi.search(term, controller.signal)
        .then((result) => { if (!controller.signal.aborted) setState({ status: "done", result }); })
        .catch(() => { if (!controller.signal.aborted) setState({ status: "error", result: null }); });
    }, delay);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [term, delay]);
  return state;
}

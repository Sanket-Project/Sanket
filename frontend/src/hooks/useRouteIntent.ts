import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";

/**
 * Runs `handler` once when the router state carries `key` (set by quick actions),
 * then clears the state so a reload or Back does not repeat it. Keyed by
 * location.key, so React StrictMode's double effect cannot fire it twice.
 */
export function useRouteIntent<T = unknown>(key: string, handler: (value: T) => void, ready = true): void {
  const location = useLocation();
  const navigate = useNavigate();
  const handlerRef = useRef(handler);
  const handled = useRef<string | null>(null);
  useEffect(() => { handlerRef.current = handler; });
  const value = (location.state as Record<string, unknown> | null)?.[key];
  useEffect(() => {
    if (value == null || value === false || !ready || handled.current === location.key) return;
    handled.current = location.key;
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    handlerRef.current(value as T);
  }, [value, ready, location.key, location.pathname, location.search, navigate]);
}

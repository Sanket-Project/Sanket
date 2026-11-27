import { useCallback, useSyncExternalStore } from "react";

export type ChartType = "line" | "area" | "bar" | "pie" | "donut";
export const TREND_TYPES = ["line", "area", "bar"] as const;
export const CATEGORY_TYPES = ["bar", "pie", "donut"] as const;
const memory = new Map<string, ChartType>();
const changed = "sanket-chart-preference";
const subscribe = (listener: () => void) => {
  window.addEventListener(changed, listener);
  window.addEventListener("storage", listener);
  return () => { window.removeEventListener(changed, listener); window.removeEventListener("storage", listener); };
};

/** Presentation preferences only; no customer data is stored. */
export function useChartType<T extends ChartType>(id: string, types: readonly T[], initial: T): [T, (value: T) => void] {
  const key = `sanket.chart.${id}`;
  const snapshot = useCallback(() => {
    if (memory.has(key)) {
      const temporary = memory.get(key);
      return types.includes(temporary as T) ? temporary as T : initial;
    }
    let saved: string | null | undefined;
    try { saved = localStorage.getItem(key); } catch { saved = memory.get(key); }
    return types.includes(saved as T) ? saved as T : initial;
  }, [key, types, initial]);
  const value = useSyncExternalStore(subscribe, snapshot, () => initial);
  const setValue = (next: T) => {
    if (!types.includes(next)) return;
    try { localStorage.setItem(key, next); memory.delete(key); }
    catch { memory.set(key, next); }
    window.dispatchEvent(new Event(changed));
  };
  return [value, setValue];
}


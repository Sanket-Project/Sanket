import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** The Forecasts area's tab row hands its right-hand side to the open tab through this. */
export const ForecastActionsSlot = createContext<HTMLElement | null>(null);

/**
 * Page-level actions (exports) for a Forecasts tab. Inside the Forecasts area they sit on the
 * tab row, beside "Standard forecast / Hybrid", so the page does not open with a half-empty row.
 * Rendered anywhere else, they stay where they are.
 */
export function ForecastAreaActions({ children }: { children: ReactNode }) {
  const slot = useContext(ForecastActionsSlot);
  return slot ? createPortal(children, slot) : <>{children}</>;
}

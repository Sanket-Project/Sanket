import clsx from "clsx";
import { createContext, useContext, useState, type ReactNode } from "react";

type Slot = { slot: HTMLElement | null; setSlot: (el: HTMLElement | null) => void };
const PageActionsContext = createContext<Slot | null>(null);

/** Wraps the routed page (AppShell) so a page header can hand its actions to the page's main card. */
export function PageActionsScope({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return <PageActionsContext.Provider value={{ slot, setSlot }}>{children}</PageActionsContext.Provider>;
}

/** Where the page's actions (refresh, export…) belong: on the main card's title row. */
export function PageActionsSlot({ className }: { className?: string }) {
  const ctx = useContext(PageActionsContext);
  return <div ref={ctx?.setSlot} className={clsx("flex flex-wrap items-center justify-end gap-2 empty:hidden", className)} />;
}

/** The mounted slot, or null when the page has not marked one (the header then keeps its own row). */
export function usePageActionsSlot(): HTMLElement | null {
  return useContext(PageActionsContext)?.slot ?? null;
}

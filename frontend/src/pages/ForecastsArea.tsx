import clsx from "clsx";
import { useState } from "react";
import { NavLink } from "react-router";
import { ForecastActionsSlot } from "@/components/forecast/ForecastAreaActions";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { ForecastsPage } from "./Forecasts";
import { HybridForecastsPage } from "./HybridForecasts";

const TABS = [
  { to: "/workspace/forecasts", label: "Standard forecast", end: true, tag: null },
  { to: "/workspace/forecasts/hybrid", label: "Hybrid", end: false, tag: "Scenario" },
] as const;

/** One Forecasts area (spec §7). Each tab is its own address, so the tabs are links, not ARIA tabs. */
export function ForecastsArea({ tab = "standard" }: { tab?: "standard" | "hybrid" }) {
  const industry = useWorkspaceIndustry();
  const [actionsSlot, setActionsSlot] = useState<HTMLDivElement | null>(null);
  return (
    <div className="min-w-0 space-y-2.5 animate-fade-in" data-industry={industry}>
      {/* Like the Dashboard: the top bar's breadcrumb names the page, so the title is for screen readers. */}
      <h1 className="sr-only">Forecasts</h1>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav aria-label="Forecast type" className="inline-flex max-w-full gap-1 rounded-xl p-1 surface-glass">
        {TABS.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end}
            className={({ isActive }) => clsx(
              "focus-ring inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm font-semibold transition-colors duration-fast ease-standard",
              isActive ? "bg-surface text-content shadow-sm" : "text-content-muted hover:text-content",
            )}>
            {item.label}
            {item.tag && <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-200">{item.tag}</span>}
          </NavLink>
        ))}
        </nav>
        <div ref={setActionsSlot} className="flex flex-wrap items-center justify-end gap-2 empty:hidden" />
      </div>
      <ForecastActionsSlot.Provider value={actionsSlot}>
        {tab === "standard" ? <ForecastsPage /> : <HybridForecastsPage />}
      </ForecastActionsSlot.Provider>
    </div>
  );
}

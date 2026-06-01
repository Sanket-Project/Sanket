import { NavLink } from "react-router-dom";
import clsx from "clsx";
import {
  LayoutDashboard,
  Package,
  Boxes,
  Radio,
  LineChart,
  Settings as SettingsIcon,
  ShieldCheck,
  Activity,
  Sparkles,
  AlertOctagon,
  Zap,
  DollarSign,
  FlaskConical,
  GitBranch,
  BarChart3,
  Warehouse,
} from "lucide-react";
import { useIndustryStore } from "@/stores/industry";

const NAV_MAIN = [
  { to: "/workspace",                label: "Dashboard",       icon: LayoutDashboard, exact: true },
  { to: "/workspace/products",       label: "Products",        icon: Package },
  { to: "/workspace/skus",           label: "SKUs",            icon: Boxes },
  { to: "/workspace/inventory",      label: "Inventory",       icon: Warehouse },
  { to: "/workspace/signals",        label: "Signals",         icon: Radio },
];

const NAV_INTELLIGENCE = [
  { to: "/workspace/trends",         label: "Market Trends",   icon: Activity },
  { to: "/workspace/forecasts",      label: "Forecasts",       icon: LineChart, exact: true },
  { to: "/workspace/forecasts/hybrid", label: "Hybrid Forecasts", icon: Sparkles },
  { to: "/workspace/alerts",         label: "Shortage Alerts", icon: AlertOctagon },
];

const NAV_ANALYTICS = [
  { to: "/workspace/financial",            label: "Financial Impact",    icon: DollarSign },
  { to: "/workspace/scenarios",            label: "What-if Scenarios",   icon: FlaskConical },
  { to: "/workspace/alerts/cross-industry", label: "Cross-Industry",    icon: GitBranch },
  { to: "/workspace/forecast-accuracy",    label: "Forecast Accuracy",   icon: BarChart3 },
];

const navItemClass = ({ isActive }: { isActive: boolean }) =>
  clsx(
    "flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 cursor-pointer select-none group tactile-press",
    isActive
      ? "text-violet-700 bg-gradient-to-r from-violet-50 to-purple-50/60 border border-violet-200/70 shadow-sm shadow-violet-100"
      : "text-slate-500 hover:text-slate-800 hover:bg-slate-50/80",
  );

export const Sidebar = () => {
  const industry = useIndustryStore((s) => s.activeIndustry);
  const isPharma = industry === "pharma";

  return (
    <aside
      className="flex flex-col shrink-0 border-r relative z-20"
      style={{
        width: "var(--sidebar-w, 240px)",
        background: "rgba(255,255,255,0.82)",
        backdropFilter: "blur(24px) saturate(180%)",
        WebkitBackdropFilter: "blur(24px) saturate(180%)",
        borderRight: "1px solid rgba(226,232,240,0.8)",
        boxShadow: "2px 0 20px rgba(0,0,0,0.04), inset -1px 0 0 rgba(255,255,255,0.7)",
      }}
    >
      {/* ── Logo ── */}
      <div className="px-5 py-5 flex items-center gap-3 border-b border-slate-100/80">
        <div
          className="h-9 w-9 rounded-xl flex items-center justify-center font-black text-white text-base shrink-0"
          style={{
            background: "linear-gradient(135deg, #7c3aed 0%, #a855f7 50%, #6366f1 100%)",
            boxShadow: "0 4px 12px rgba(124,58,237,0.35), inset 0 1px 0 rgba(255,255,255,0.2)",
          }}
        >
          P
        </div>
        <div>
          <div className="font-bold text-slate-900 tracking-tight leading-none text-sm">
            PRISMA
          </div>
          <div className="text-[9px] uppercase tracking-[0.12em] text-slate-400 mt-0.5 font-semibold flex items-center gap-1">
            <Zap size={8} className="text-violet-500 heartbeat-dot" />
            Predictive OS
          </div>
        </div>
      </div>

      {/* ── Navigation ── */}
      <nav className="flex-1 px-3 py-3 space-y-0.5 overflow-y-auto">
        {/* Core */}
        <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-slate-300 px-3 mb-1.5 mt-1">
          Core
        </p>
        {NAV_MAIN.map(({ to, label, icon: Icon, exact }) => (
          <NavLink key={to} to={to} end={exact} className={navItemClass}>
            {({ isActive }) => (
              <>
                <span
                  className={clsx(
                    "flex items-center justify-center h-7 w-7 rounded-lg transition-all duration-200",
                    isActive
                      ? "bg-violet-100 text-violet-600"
                      : "text-slate-400 group-hover:text-slate-600 group-hover:bg-slate-100",
                  )}
                >
                  <Icon size={15} />
                </span>
                {label}
              </>
            )}
          </NavLink>
        ))}

        {/* Intelligence */}
        <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-slate-300 px-3 mb-1.5 mt-4">
          Intelligence
        </p>
        {NAV_INTELLIGENCE.map(({ to, label, icon: Icon, exact }) => (
          <NavLink key={to} to={to} end={exact} className={navItemClass}>
            {({ isActive }) => (
              <>
                <span
                  className={clsx(
                    "flex items-center justify-center h-7 w-7 rounded-lg transition-all duration-200",
                    isActive
                      ? "bg-violet-100 text-violet-600"
                      : "text-slate-400 group-hover:text-slate-600 group-hover:bg-slate-100",
                  )}
                >
                  <Icon size={15} />
                </span>
                {label}
              </>
            )}
          </NavLink>
        ))}

        {/* Analytics */}
        <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-slate-300 px-3 mb-1.5 mt-4">
          Analytics
        </p>
        {NAV_ANALYTICS.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} className={navItemClass}>
            {({ isActive }) => (
              <>
                <span
                  className={clsx(
                    "flex items-center justify-center h-7 w-7 rounded-lg transition-all duration-200",
                    isActive
                      ? "bg-violet-100 text-violet-600"
                      : "text-slate-400 group-hover:text-slate-600 group-hover:bg-slate-100",
                  )}
                >
                  <Icon size={15} />
                </span>
                {label}
              </>
            )}
          </NavLink>
        ))}

        {/* Pharma-only */}
        {isPharma && (
          <>
            <p className="text-[9px] font-bold uppercase tracking-[0.12em] text-slate-300 px-3 mb-1.5 mt-4">
              Compliance
            </p>
            <NavLink to="/workspace/pharma/batches" className={navItemClass}>
              {({ isActive }) => (
                <>
                  <span
                    className={clsx(
                      "flex items-center justify-center h-7 w-7 rounded-lg transition-all duration-200",
                      isActive
                        ? "bg-emerald-100 text-emerald-600"
                        : "text-slate-400 group-hover:text-slate-600 group-hover:bg-slate-100",
                    )}
                  >
                    <ShieldCheck size={15} />
                  </span>
                  GxP Batches
                </>
              )}
            </NavLink>
          </>
        )}
      </nav>

      {/* ── Settings ── */}
      <div
        className="p-3 border-t border-slate-100/80"
        style={{ boxShadow: "inset 0 1px 0 rgba(255,255,255,0.8)" }}
      >
        <NavLink to="/workspace/settings" className={navItemClass}>
          {({ isActive }) => (
            <>
              <span
                className={clsx(
                  "flex items-center justify-center h-7 w-7 rounded-lg transition-all duration-200",
                  isActive
                    ? "bg-slate-100 text-slate-700"
                    : "text-slate-400 group-hover:text-slate-600 group-hover:bg-slate-100",
                )}
              >
                <SettingsIcon size={15} />
              </span>
              Settings
            </>
          )}
        </NavLink>
      </div>
    </aside>
  );
};

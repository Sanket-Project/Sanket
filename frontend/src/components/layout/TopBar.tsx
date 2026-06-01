import { useState, useEffect, useRef } from "react";
import { LogOut, User as UserIcon, Bell, Shield, Mail, Building, Briefcase, ExternalLink, AlertOctagon, AlertTriangle, Info, CheckCircle2, Sun, Moon } from "lucide-react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "@/stores/auth";
import { IndustrySwitcher } from "@/components/layout/IndustrySwitcher";
import { Button } from "@/components/ui/Button";
import { useIndustryContext } from "@/hooks/useIndustryContext";
import { Badge } from "@/components/ui/Badge";
import { useCurrencyStore } from "@/stores/currency";
import { shortageAlertsApi } from "@/api/shortageAlerts";
import { useIndustryStore } from "@/stores/industry";
import { fmtRelative } from "@/utils/format";

export const TopBar = () => {
  const { logout, role, decodeToken } = useAuthStore();
  const { data: ctx } = useIndustryContext();
  const { currency, setCurrency } = useCurrencyStore();
  const activeIndustry = useIndustryStore((s) => s.activeIndustry);

  const [darkMode, setDarkMode] = useState(() => {
    const theme = localStorage.getItem("prisma.theme");
    return theme ? theme === "dark" : document.documentElement.classList.contains("dark");
  });

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add("dark");
      localStorage.setItem("prisma.theme", "dark");
    } else {
      document.documentElement.classList.remove("dark");
      localStorage.setItem("prisma.theme", "light");
    }
  }, [darkMode]);

  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfile, setShowProfile] = useState(false);

  const notificationRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  // Decode access token to retrieve email and name
  const decoded = decodeToken();

  // Fetch active open shortage alerts (up to 5)
  const { data: openAlerts } = useQuery({
    queryKey: ["alerts", activeIndustry, "open", "top-bar"],
    queryFn: () =>
      shortageAlertsApi.list({
        status: "open",
        hours: 168,
        limit: 5,
      }),
    refetchInterval: 30_000,
    enabled: !!activeIndustry,
  });

  // Handle click outside to close dropdowns
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (
        notificationRef.current &&
        !notificationRef.current.contains(target)
      ) {
        setShowNotifications(false);
      }
      if (
        profileRef.current &&
        !profileRef.current.contains(target)
      ) {
        setShowProfile(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const SEVERITY_ICONS = {
    critical: <AlertOctagon size={14} className="text-rose-500 shrink-0 mt-0.5" />,
    warning: <AlertTriangle size={14} className="text-amber-500 shrink-0 mt-0.5" />,
    info: <Info size={14} className="text-cyan-500 shrink-0 mt-0.5" />,
  };

  return (
    <header
      className="h-14 px-6 flex items-center justify-between relative z-30 shrink-0"
      style={{
        background: "rgba(255,255,255,0.80)",
        backdropFilter: "blur(20px) saturate(160%)",
        WebkitBackdropFilter: "blur(20px) saturate(160%)",
        borderBottom: "1px solid rgba(226,232,240,0.75)",
        boxShadow: "0 1px 12px rgba(0,0,0,0.04), inset 0 -1px 0 rgba(226,232,240,0.5)",
      }}
    >
      {/* Left: industry switcher + context badges */}
      <div className="flex items-center gap-3">
        <IndustrySwitcher />
        {ctx?.is_gxp && (
          <Badge variant="success" className="text-[10px] font-bold tracking-wide">
            GxP • 21 CFR Part 11
          </Badge>
        )}
        {ctx && !ctx.is_gxp && (
          <span
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-violet-600 border border-violet-200/60"
            style={{ background: "rgba(124,58,237,0.06)" }}
          >
            {ctx.default_horizon_weeks}w horizon
          </span>
        )}
      </div>

      {/* Right: user area */}
      <div className="flex items-center gap-2">
        {/* Currency Switcher */}
        <button
          onClick={() => setCurrency(currency === "USD" ? "INR" : "USD")}
          className="relative h-8 px-2.5 flex items-center gap-1.5 rounded-lg text-[10px] uppercase font-bold border border-slate-200/80 text-slate-500 hover:text-violet-600 hover:border-violet-300 hover:bg-violet-50/20 transition-all duration-200 active:scale-95 shadow-sm bg-white shrink-0 cursor-pointer select-none"
          title="Switch currency profile"
        >
          <span className="text-[9px] text-violet-500 font-mono tracking-wider font-extrabold">{currency === "USD" ? "$" : "₹"}</span>
          <span>{currency}</span>
        </button>

        {/* Dark Mode Toggle */}
        <button
          onClick={() => setDarkMode(!darkMode)}
          className="relative h-8 w-8 flex items-center justify-center rounded-lg border border-slate-200/80 text-slate-400 hover:text-violet-650 hover:border-violet-300 hover:bg-violet-50/20 transition-all duration-200 active:scale-95 shadow-sm bg-white shrink-0 cursor-pointer select-none tactile-press"
          title={darkMode ? "Switch to light mode" : "Switch to dark mode"}
        >
          {darkMode ? <Sun size={15} className="text-amber-500" /> : <Moon size={15} className="text-violet-600" />}
        </button>

        {/* Notification bell and dropdown */}
        <div className="relative" ref={notificationRef}>
          <button
            onClick={() => {
              setShowNotifications(!showNotifications);
              setShowProfile(false);
            }}
            className={`relative h-8 w-8 flex items-center justify-center rounded-lg transition-all duration-200 cursor-pointer ${
              showNotifications ? "bg-slate-100 text-slate-700" : "text-slate-400 hover:text-slate-600 hover:bg-slate-100/80"
            }`}
            title="Notifications"
          >
            <Bell size={16} />
            {openAlerts && openAlerts.length > 0 && (
              <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white animate-pulse" />
            )}
          </button>

          {showNotifications && (
            <div className="absolute right-0 mt-2 w-80 bg-white rounded-xl border border-slate-200/80 shadow-2xl shadow-slate-200/50 backdrop-blur-md overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200 z-50">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50/60">
                <span className="font-semibold text-xs text-slate-800 tracking-wide uppercase">Shortage Warnings</span>
                {openAlerts && openAlerts.length > 0 && (
                  <Badge variant="warning" className="text-[10px] font-extrabold px-1.5 py-0.5">
                    {openAlerts.length} open
                  </Badge>
                )}
              </div>
              <div className="max-h-[300px] overflow-y-auto">
                {openAlerts && openAlerts.length > 0 ? (
                  <div className="divide-y divide-slate-100">
                    {openAlerts.map((alert) => (
                      <Link
                        key={alert.id}
                        to="/workspace/alerts"
                        onClick={() => setShowNotifications(false)}
                        className="flex gap-2.5 p-3.5 hover:bg-slate-50/50 transition-colors duration-150 text-left items-start group"
                      >
                        {SEVERITY_ICONS[alert.severity as keyof typeof SEVERITY_ICONS] || SEVERITY_ICONS.info}
                        <div className="flex-1 min-w-0">
                          <p className="text-[11.5px] font-bold text-slate-700 leading-tight group-hover:text-violet-600 transition-colors duration-150">
                            {alert.title}
                          </p>
                          <p className="text-[10px] text-slate-400 mt-1 line-clamp-2 leading-relaxed">
                            {alert.message}
                          </p>
                          <p className="text-[9px] font-medium text-slate-400/85 mt-1.5 flex items-center gap-1">
                            <span>{fmtRelative(alert.fired_at)}</span>
                          </p>
                        </div>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-8 px-4 text-center">
                    <CheckCircle2 size={24} className="text-emerald-500 stroke-[1.5] mb-2" />
                    <p className="text-[11px] font-bold text-slate-700">All Systems Healthy</p>
                    <p className="text-[10px] text-slate-400 mt-0.5 max-w-[200px]">No active inventory shortages or trend volatility risks detected.</p>
                  </div>
                )}
              </div>
              <Link
                to="/workspace/alerts"
                onClick={() => setShowNotifications(false)}
                className="block text-center py-2.5 text-[10.5px] font-extrabold uppercase tracking-wider text-slate-500 hover:text-violet-600 bg-slate-50/40 hover:bg-slate-50 border-t border-slate-100 transition-all duration-150"
              >
                View all alerts
              </Link>
            </div>
          )}
        </div>

        {/* Divider */}
        <div className="w-px h-5 bg-slate-200/80 mx-1" />

        {/* Role badge */}
        <span
          className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider text-violet-600 border border-violet-200/60"
          style={{ background: "rgba(124,58,237,0.07)" }}
        >
          {role}
        </span>

        {/* Avatar and Profile Menu */}
        <div className="relative" ref={profileRef}>
          <button
            onClick={() => {
              setShowProfile(!showProfile);
              setShowNotifications(false);
            }}
            className="h-8 w-8 rounded-full flex items-center justify-center shadow-sm ring-2 ring-white hover:ring-violet-300 transition-all duration-200 cursor-pointer select-none outline-none active:scale-95 shrink-0"
            style={{
              background: "linear-gradient(135deg, #7c3aed 0%, #a855f7 100%)",
            }}
          >
            <UserIcon size={14} className="text-white" />
          </button>

          {showProfile && (
            <div className="absolute right-0 mt-2 w-72 bg-white rounded-xl border border-slate-200/80 shadow-2xl shadow-slate-200/50 backdrop-blur-md overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200 z-50">
              {/* Profile Card Header */}
              <div className="p-4 border-b border-slate-100 flex flex-col items-center text-center bg-slate-50/60">
                <div
                  className="h-12 w-12 rounded-full flex items-center justify-center shadow-md ring-4 ring-white mb-2"
                  style={{
                    background: "linear-gradient(135deg, #7c3aed 0%, #a855f7 100%)",
                  }}
                >
                  <UserIcon size={20} className="text-white" />
                </div>
                <h4 className="font-bold text-xs.5 text-slate-800 leading-tight">
                  {decoded?.name || "Platform Owner"}
                </h4>
                <p className="text-[10px] text-slate-400 mt-0.5 break-all flex items-center gap-1 font-medium justify-center">
                  <Mail size={10} className="shrink-0 text-slate-350" />
                  <span>{decoded?.email || "owner@prisma-dev.com"}</span>
                </p>
              </div>

              {/* User Context Details */}
              <div className="p-3.5 space-y-2 text-left">
                <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg border border-slate-100/50 bg-slate-50/30">
                  <Shield size={11} className="text-violet-500 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[9px] uppercase font-bold text-slate-400 leading-none">Security Role</p>
                    <p className="text-[10px] font-bold text-slate-700 uppercase mt-0.5">{decoded?.role || role || "owner"}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg border border-slate-100/50 bg-slate-50/30">
                  <Building size={11} className="text-violet-500 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[9px] uppercase font-bold text-slate-400 leading-none">Organization ID</p>
                    <p className="text-[10px] font-mono font-bold text-slate-500 truncate mt-0.5" title={decoded?.tid || ""}>
                      {decoded?.tid || "prisma-dev-tenant"}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg border border-slate-100/50 bg-slate-50/30">
                  <Briefcase size={11} className="text-violet-500 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[9px] uppercase font-bold text-slate-400 leading-none">Workspace Sector</p>
                    <p className="text-[10px] font-bold text-slate-700 uppercase mt-0.5 flex items-center gap-1.5">
                      <span>{ctx?.display_name || activeIndustry || "fashion"}</span>
                      {ctx?.is_gxp && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" title="GxP Compliant Pipeline" />}
                    </p>
                  </div>
                </div>
              </div>

              {/* Navigation Action Links */}
              <div className="px-3 border-t border-slate-100 py-1.5 bg-slate-50/20">
                <Link
                  to="/workspace/billing"
                  onClick={() => setShowProfile(false)}
                  className="flex items-center justify-between p-2 rounded-lg text-[10.5px] font-bold text-slate-600 hover:text-violet-600 hover:bg-slate-50 transition-colors duration-150"
                >
                  <span>Subscription Plan</span>
                  <ExternalLink size={10} className="text-slate-400" />
                </Link>
                <Link
                  to="/workspace/settings"
                  onClick={() => setShowProfile(false)}
                  className="flex items-center justify-between p-2 rounded-lg text-[10.5px] font-bold text-slate-600 hover:text-violet-600 hover:bg-slate-50 transition-colors duration-150"
                >
                  <span>Platform Settings</span>
                  <ExternalLink size={10} className="text-slate-400" />
                </Link>
              </div>

              {/* Logout Button */}
              <button
                onClick={() => {
                  setShowProfile(false);
                  logout();
                }}
                className="w-full py-3 bg-rose-50/40 hover:bg-rose-50 text-rose-600 text-[10.5px] font-extrabold uppercase tracking-wider border-t border-slate-100 transition-all duration-150 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut size={12} />
                <span>Sign out from account</span>
              </button>
            </div>
          )}
        </div>

        {/* Sign out */}
        <Button
          variant="ghost"
          size="sm"
          icon={<LogOut size={13} />}
          onClick={() => logout()}
          className="text-slate-400 hover:text-slate-700 text-xs hidden sm:inline-flex"
        >
          Sign out
        </Button>
      </div>
    </header>
  );
};

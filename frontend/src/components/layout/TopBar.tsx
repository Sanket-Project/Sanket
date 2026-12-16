import { useState, useEffect, useRef } from "react";
import {
  LogOut,
  User as UserIcon,
  Bell,
  Shield,
  Mail,
  Building,
  Briefcase,
  ExternalLink,
  AlertOctagon,
  AlertTriangle,
  Info,
  CheckCircle2,
  Sun,
  Moon,
  Menu,
} from "@/components/ui/icons";
import { Link, useLocation, useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "@/stores/auth";
import { useIndustryContext } from "@/hooks/useIndustryContext";
import { Badge } from "@/components/ui/Badge";
import { shortageAlertsApi } from "@/api/shortageAlerts";
import { decisionsApi } from "@/api/decisions";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { useSidebarStore } from "@/stores/sidebar";
import { WorkspaceIndustryBadge } from "./WorkspaceIndustryBadge";
import { fmtRelative } from "@/utils/format";
import { breadcrumbsFor } from "@/config/navigation";
import { applyTheme, useTheme } from "@/stores/theme";
import { CompanyIdentity } from "./CompanyIdentity";

export const TopBar = () => {
  const { logout, role, decodeToken } = useAuthStore();
  const { data: ctx } = useIndustryContext();
  const navigate = useNavigate();

  const handleSignOut = async () => {
    navigate("/login", { replace: true });
    await logout();
  };
  const activeIndustry = useWorkspaceIndustry();
  const toggleMobile = useSidebarStore((s) => s.toggleMobile);
  const mobileOpen = useSidebarStore((s) => s.mobileOpen);
  const location = useLocation();

  // Shared with quick actions, so either can switch the theme (spec §5.3).
  const darkMode = useTheme((s) => s.dark);
  const setDarkMode = useTheme((s) => s.setDark);
  useEffect(() => { applyTheme(darkMode); }, [darkMode]);

  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfile, setShowProfile] = useState(false);

  const notificationRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  const decoded = decodeToken();

  // Use a shared query key so if the ShortageAlerts page is also mounted,
  // React Query deduplicates the request and serves from the same cache entry.
  const { data: openAlerts, isPending: alertsPending, isError: alertsFailed } = useQuery({
    queryKey: ["alerts", activeIndustry, "open", "all"],
    queryFn: () => shortageAlertsApi.list({ status: "open", hours: 168, limit: 200 }),
    refetchInterval: 30_000,
    enabled: !!activeIndustry,
    select: (data) => data.slice(0, 5),
  });
  const { data: decisionData, isPending: decisionsPending, isError: decisionsFailed } = useQuery({
    queryKey: ["decisions", activeIndustry, "open", "topbar"],
    queryFn: () => decisionsApi.list({ status: "open", limit: 50 }),
    staleTime: 30_000,
    retry: false,
  });
  const decisionRisks = (decisionData?.decisions ?? []).filter((decision) => {
    const cover = decision.inputs.days_of_cover;
    return typeof cover === "number" && typeof decision.inputs.lead_time_days === "number" && cover <= decision.inputs.lead_time_days;
  }).slice(0, 5);
  const warningCount = (openAlerts?.length ?? 0) || decisionRisks.length;

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (profileRef.current && !profileRef.current.contains(target)) { setShowProfile(false); setShowNotifications(false); }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (!showProfile && !showNotifications) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const container = showNotifications ? notificationRef.current : profileRef.current;
      if (showNotifications) setShowNotifications(false);
      else setShowProfile(false);
      container?.querySelector<HTMLButtonElement>("button")?.focus();
    };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [showProfile, showNotifications]);

  const SEVERITY_ICONS = {
    critical: <AlertOctagon size={15} className="text-rose-500 shrink-0 mt-0.5" />,
    warning: <AlertTriangle size={15} className="text-amber-500 shrink-0 mt-0.5" />,
    info: <Info size={15} className="text-cyan-500 shrink-0 mt-0.5" />,
  };

  const getInitials = (name: string) => {
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .substring(0, 2)
      .toUpperCase();
  };

  const userInitials = decoded?.name ? getInitials(decoded.name) : "JR";

  const profileAction = "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-content hover:bg-surface-2 transition-colors";

  return (
    <header className="relative z-30 mx-2.5 mt-2.5 flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl px-3 py-1.5 surface-glass md:px-4">
      {/* Left: menu (below lg) and where you are */}
      <div className="flex min-w-0 flex-1 basis-0 items-center gap-2 md:gap-4">
        <button
          onClick={toggleMobile}
          className="lg:hidden h-9 w-9 grid place-items-center rounded-xl border border-line bg-surface text-content-muted hover:text-content hover:bg-surface-2 transition-all duration-150 tactile-press shrink-0"
          aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={mobileOpen}
          aria-haspopup="true"
        >
          <Menu size={18} aria-hidden="true" />
        </button>
        <nav aria-label="Breadcrumb" className="hidden min-w-0 lg:block">
          <ol className="flex min-w-0 items-center gap-1.5 text-[13px] font-medium select-none">
            {breadcrumbsFor(location.pathname).map((bc, idx, arr) => (
              <li key={`${bc.label}-${idx}`} className="flex min-w-0 items-center gap-1.5">
                {bc.href ? (
                  <Link to={bc.href} className="whitespace-nowrap text-content-subtle transition-colors hover:text-content">
                    {bc.label}
                  </Link>
                ) : idx === arr.length - 1 ? (
                  <span aria-current="page" className="truncate font-semibold text-content">{bc.label}</span>
                ) : (
                  <span className="whitespace-nowrap text-content-subtle">{bc.label}</span>
                )}
                {idx < arr.length - 1 && <span aria-hidden="true" className="text-content-subtle">/</span>}
              </li>
            ))}
          </ol>
        </nav>
      </div>

      {/* Centre: whose workspace this is. The equal-width sides keep it in the middle. */}
      <div className="flex min-w-0 justify-center">
        <CompanyIdentity />
      </div>

      {/* Right: workspace, profile */}
      <div className="ml-auto flex flex-1 basis-0 items-center justify-end gap-1.5 sm:gap-2.5">
        <WorkspaceIndustryBadge />
        {ctx?.is_gxp && (
          <Badge variant="success" className="hidden lg:inline-flex">
            GxP · 21 CFR Part 11
          </Badge>
        )}

        {/* Profile */}
        <div className="relative" ref={profileRef}>
          <button
            onClick={() => {
              setShowProfile(!showProfile);
              setShowNotifications(false);
            }}
            className="relative h-9 w-9 rounded-full grid place-items-center text-accent-fg shadow-sm ring-2 ring-[var(--surface)] hover:ring-[var(--accent-ring)] transition-all duration-200 active:scale-95 shrink-0 font-semibold text-xs tracking-wider"
            style={{ background: "var(--accent)" }}
            aria-label="Open profile menu"
            aria-describedby={warningCount > 0 ? "profile-unread" : undefined}
            aria-expanded={showProfile}
            aria-haspopup="true"
          >
            {userInitials}
            {warningCount > 0 && <><span aria-hidden="true" className="absolute right-0 top-0 h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-[var(--surface)]" /><span id="profile-unread" className="sr-only">{warningCount} active notification{warningCount === 1 ? "" : "s"}</span></>}
          </button>

          {showProfile && (
            <div className="absolute right-0 mt-2 w-[min(22rem,calc(100vw-2rem))] max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-2xl surface-glass-strong animate-slide-up z-50">
              <div className="p-4 flex flex-col items-center text-center border-b border-line">
                <div className="h-12 w-12 rounded-full grid place-items-center text-accent-fg shadow-sm mb-2" style={{ background: "var(--accent)" }}>
                  <UserIcon size={20} />
                </div>
                <h4 className="font-heading font-semibold text-sm text-content leading-tight">
                  {decoded?.name || "Platform Owner"}
                </h4>
                <p className="text-xs text-content-subtle mt-1 break-all flex items-center gap-1 justify-center">
                  <Mail size={11} className="shrink-0" />
                  <span>{decoded?.email || "—"}</span>
                </p>
              </div>

              <div className="border-b border-line p-2">
                {/* Dark mode */}
                <button
                  onClick={() => setDarkMode(!darkMode)}
                  className={profileAction}
                  title={darkMode ? "Light mode" : "Dark mode"}
                  aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
                  aria-pressed={darkMode}
                >
                  {darkMode ? <Sun size={16} className="text-amber-500" aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
                  <span className="flex-1 text-left">Dark mode</span><span className="text-xs text-content-muted">{darkMode ? "On" : "Off"}</span>
                </button>

                {/* Notifications */}
                <div className="relative" ref={notificationRef}>
                  <button
                    onClick={() => {
                      setShowNotifications(!showNotifications);
                    }}
                    className={profileAction}
                    title="Notifications"
                    aria-label="Open notifications"
                    aria-expanded={showNotifications}
                    aria-controls="profile-notifications"
                  >
                    <Bell size={16} aria-hidden="true" /><span className="flex-1 text-left">Notifications</span>
                    {warningCount > 0 && (
                      <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent">{warningCount}</span>
                    )}
                  </button>

                  {showNotifications && (
                    <div id="profile-notifications" className="mt-1 rounded-xl border border-line bg-surface overflow-hidden">
                      <div className="px-4 py-3 border-b border-line flex items-center justify-between">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-content-subtle">
                          System Warnings
                        </span>
                        {warningCount > 0 && <Badge variant="warning">{warningCount} open</Badge>}
                      </div>
                      <div className="max-h-[300px] overflow-y-auto">
                        {alertsPending || decisionsPending ? (
                          <p role="status" className="p-5 text-sm text-content-muted">Checking alerts…</p>
                        ) : openAlerts && openAlerts.length > 0 ? (
                          <div className="divide-y divide-line">
                            {openAlerts.map((alert) => (
                              <Link
                                key={alert.id}
                                to="/workspace/alerts"
                                onClick={() => { setShowNotifications(false); setShowProfile(false); }}
                                className="flex gap-3 p-4 hover:bg-surface-2 transition-colors text-left items-start group"
                              >
                                {SEVERITY_ICONS[alert.severity as keyof typeof SEVERITY_ICONS] || SEVERITY_ICONS.info}
                                <div className="flex-1 min-w-0">
                                  <p className="text-[13px] font-semibold text-content leading-snug group-hover:text-[var(--accent)] transition-colors">
                                    {alert.title}
                                  </p>
                                  <p className="text-xs text-content-muted mt-0.5 line-clamp-2 leading-normal">{alert.message}</p>
                                  <p className="text-[11px] font-medium text-content-subtle mt-1.5">{fmtRelative(alert.fired_at)}</p>
                                </div>
                              </Link>
                            ))}
                          </div>
                        ) : decisionRisks.length > 0 ? (
                          <div className="divide-y divide-line">
                            {decisionRisks.map((decision) => (
                              <Link
                                key={decision.id}
                                to="/workspace/decisions"
                                onClick={() => { setShowNotifications(false); setShowProfile(false); }}
                                className="flex gap-3 p-4 hover:bg-surface-2 transition-colors text-left items-start group"
                              >
                                <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-500" />
                                <div className="min-w-0 flex-1">
                                  <p className="text-[13px] font-semibold text-content group-hover:text-[var(--accent)]">{decision.sku_code ?? "SKU needs review"}</p>
                                  <p className="mt-0.5 text-xs leading-normal text-content-muted">{decision.headline}</p>
                                  <p className="mt-1.5 text-[11px] font-medium text-content-subtle">{decision.inputs.days_of_cover?.toFixed(0)} days cover · {decision.inputs.lead_time_days} day lead time</p>
                                </div>
                              </Link>
                            ))}
                          </div>
                        ) : alertsFailed || decisionsFailed ? (
                          <div role="status" className="p-5 text-sm">
                            <p className="font-semibold text-content">Alerts unavailable</p>
                            <p className="mt-1 leading-relaxed text-content-muted">We could not check every source. Open alerts to review and retry.</p>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center justify-center py-10 px-4 text-center">
                            <CheckCircle2 size={24} className="text-emerald-500 mb-2" />
                            <p className="text-[13px] font-semibold text-content">All Systems Healthy</p>
                            <p className="text-xs text-content-subtle mt-1 max-w-[220px] leading-relaxed">
                              No active inventory shortages or trend volatility risks detected.
                            </p>
                          </div>
                        )}
                      </div>
                      <Link
                        to={openAlerts && openAlerts.length > 0 ? "/workspace/alerts" : decisionRisks.length > 0 ? "/workspace/decisions" : "/workspace/alerts"}
                        onClick={() => { setShowNotifications(false); setShowProfile(false); }}
                        className="block text-center py-3 text-[11px] font-semibold uppercase tracking-wider text-content-muted hover:text-[var(--accent)] bg-surface-2 border-t border-line transition-colors"
                      >
                        {decisionRisks.length > 0 && (!openAlerts || openAlerts.length === 0) ? "Review inventory risks" : "View all alerts"}
                      </Link>
                    </div>
                  )}
                </div>

              </div>

              <div className="p-2 space-y-1.5">
                {[
                  { icon: Shield, label: "Security Role", value: (decoded?.role || role || "owner").toString().toUpperCase() },
                  { icon: Building, label: "Organization ID", value: decoded?.tid || "—", mono: true },
                  { icon: Briefcase, label: "Workspace Sector", value: ctx?.display_name || activeIndustry || "fashion" },
                ].map(({ icon: Icon, label, value, mono }) => (
                  <div key={label} className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl border border-line bg-surface-2">
                    <Icon size={13} className="shrink-0" style={{ color: "var(--accent)" }} />
                    <div className="min-w-0">
                      <p className="text-[11px] uppercase font-semibold text-content-subtle leading-none">{label}</p>
                      <p className={`text-xs font-semibold text-content mt-1 truncate ${mono ? "font-mono" : ""}`} title={value}>
                        {value}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              <div className="px-2 pb-2 border-t border-line pt-2">
                {[
                  { to: "/workspace/billing", label: "Subscription Plan" },
                  { to: "/workspace/settings", label: "Platform Settings" },
                ].map(({ to, label }) => (
                  <Link
                    key={to}
                    to={to}
                    onClick={() => setShowProfile(false)}
                    className="flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold text-content-muted hover:text-[var(--accent)] hover:bg-surface-2 transition-colors"
                  >
                    <span>{label}</span>
                    <ExternalLink size={12} className="text-content-subtle" />
                  </Link>
                ))}
              </div>

              <button
                onClick={() => {
                  setShowProfile(false);
                  handleSignOut();
                }}
                className="w-full py-3 text-xs font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 border-t border-line transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut size={13} />
                <span>Sign out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};

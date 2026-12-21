import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import clsx from "clsx";
import { BrandLogo, LogoMark } from "../ui/Logo";
import { ChevronDown, ChevronLeft, ChevronRight, X, type AppIcon } from "@/components/ui/icons";
import { leafActive, navForIndustry, type NavEntry, type NavGroup, type NavLeaf } from "@/config/navigation";
import { useQuery } from "@tanstack/react-query";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { useAuthStore } from "@/stores/auth";
import { useSidebarStore } from "@/stores/sidebar";
import { buildApi, shortSha } from "@/api/build";
import { decisionsApi } from "@/api/decisions";

/**
 * The commit the running backend was built from.
 *
 * Deliberately visible rather than buried in an admin page: the failure this
 * guards against is a reviewer believing a fix is live when the running build
 * predates it, and that belief is only corrected by something they see without
 * looking for it. "unknown" means the build did not come from CI.
 */
const BuildStamp = () => {
  const { data } = useQuery({
    queryKey: ["build-info"],
    queryFn: buildApi.info,
    staleTime: 5 * 60_000,
    retry: false,
  });
  if (!data || import.meta.env.VITE_SHOW_BUILD_STAMP !== "true") return null;
  const sha = shortSha(data.git_sha);
  const untrusted = sha === "unknown" || sha === "dev-local";
  return (
    <p
      className={clsx(
        "px-4 pt-2 font-mono text-[10px] leading-none tracking-wide",
        untrusted ? "text-amber-500/70" : "text-content-muted/60",
      )}
      title={
        untrusted
          ? `Backend build ${data.git_sha} — not produced by CI, so its provenance is unverified`
          : `Backend build ${data.git_sha}`
      }
    >
      build {sha}
    </p>
  );
};

const DESKTOP_QUERY = "(min-width: 1024px)";
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

/** Matches Tailwind's `lg` breakpoint, where the sidebar is a permanent rail. */
function useIsDesktop() {
  const [desktop, setDesktop] = useState(
    () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(DESKTOP_QUERY).matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(DESKTOP_QUERY);
    const onChange = () => setDesktop(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  return desktop;
}

const OPEN_KEY = "sanket.nav.open";
function readOpenGroups(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch { return []; }
}
function writeOpenGroups(ids: string[]) {
  try { localStorage.setItem(OPEN_KEY, JSON.stringify(ids)); } catch { /* storage blocked: this session still works */ }
}
// The group of the last page this tab showed. Per tab (sessionStorage) so a refresh keeps a
// fold the person chose, while arriving at a group from elsewhere opens it again.
const LAST_KEY = "sanket.nav.lastGroup";
function readLastGroup(): string | null {
  try { return sessionStorage.getItem(LAST_KEY); } catch { return null; }
}
function writeLastGroup(id: string | null) {
  try { if (id) sessionStorage.setItem(LAST_KEY, id); else sessionStorage.removeItem(LAST_KEY); } catch { /* storage blocked */ }
}
function groupOfPath(groups: NavGroup[], pathname: string): string | null {
  return groups.flatMap((group) => group.entries).find((entry) => entry.children?.some((child) => leafActive(child, pathname)))?.id ?? null;
}
/** The remembered open groups, plus the current page's group when the page has just entered it. */
function initialOpenGroups(groups: NavGroup[], pathname: string): string[] {
  const ids = readOpenGroups();
  const current = groupOfPath(groups, pathname);
  return current && current !== readLastGroup() && !ids.includes(current) ? [...ids, current] : ids;
}

/** The visible count is decorative; screen readers hear the exact count and what it counts. */
const CountBadge = ({ count, noun }: { count: number; noun: string }) => (
  <>
    <span aria-hidden="true" className="min-w-5 rounded-full bg-rose-600 px-1.5 py-0.5 text-center font-mono text-[10px] font-bold leading-none text-white">
      {count > 99 ? "99+" : count}
    </span>
    <span className="sr-only"> {count} {noun}</span>
  </>
);
const BADGE_NOUN = { decisions: "open", risk: "at risk" } as const;
const railName = (label: string, badge?: number, noun?: string) => (badge && noun ? `${label}, ${badge} ${noun}` : label);

function NavLeafLink({ leaf, icon: Icon, collapsed = false, nested = false, pathname, badge, noun, onNavigate }: {
  leaf: NavLeaf; icon?: AppIcon; collapsed?: boolean; nested?: boolean; pathname: string; badge?: number; noun?: string; onNavigate?: () => void;
}) {
  const active = leafActive(leaf, pathname);
  return (
    <Link
      to={leaf.to}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? railName(leaf.label, badge, noun) : undefined}
      className={clsx(
        "group relative flex items-center rounded-xl text-sm font-medium transition-colors duration-fast ease-standard",
        collapsed ? "mx-auto h-10 w-10 justify-center" : nested ? "w-full gap-2 px-3 py-2" : "w-full gap-3 px-3 py-2.5",
        active ? "tone-soft font-semibold text-content" : "text-content-muted hover:bg-surface-3/70 hover:text-content",
      )}
    >
      {active && !collapsed && !nested && <span aria-hidden="true" className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full tone-fill" />}
      {Icon && <Icon size={18} aria-hidden="true" className="shrink-0 tone-icon" />}
      {!collapsed && <span className="min-w-0 flex-1 truncate">{leaf.label}</span>}
      {!collapsed && badge && noun ? <CountBadge count={badge} noun={noun} /> : null}
      {collapsed && badge ? <span aria-hidden="true" className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-600" /> : null}
      {collapsed && (
        <span aria-hidden="true" className="pointer-events-none absolute left-14 z-50 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold text-content opacity-0 transition-all duration-150 surface-glass-strong group-hover:translate-x-1 group-hover:opacity-100">
          {leaf.label}
        </span>
      )}
    </Link>
  );
}

/** Collapsed rail: a folded group's pages in a small frosted pop-out, on hover and on keyboard focus. */
function RailFlyout({ entry, pathname, badge, noun, onNavigate }: { entry: NavEntry; pathname: string; badge?: number; noun?: string; onNavigate?: () => void }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  // Focus that Escape hands back to the trigger must not reopen the pop-out it just closed.
  const returningFocus = useRef(false);
  const Icon = entry.icon;
  const children = entry.children ?? [];
  const active = children.some((child) => leafActive(child, pathname));
  return (
    <div
      className="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => { if (returningFocus.current) { returningFocus.current = false; return; } setOpen(true); }}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false); }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.stopPropagation();
        setOpen(false);
        if (trigger.current && document.activeElement !== trigger.current) { returningFocus.current = true; trigger.current.focus(); }
      }}
    >
      {/* Hover or focus has usually opened it already, so a click (or a tap, or Enter) only ever opens. */}
      <button ref={trigger} type="button" aria-label={railName(entry.label, badge, noun)} aria-expanded={open} aria-controls={`rail-${entry.id}`} onClick={() => setOpen(true)}
        className={clsx("relative mx-auto grid h-10 w-10 place-items-center rounded-xl transition-colors duration-fast ease-standard",
          active ? "tone-soft text-content" : "text-content-muted hover:bg-surface-3/70 hover:text-content")}>
        <Icon size={18} aria-hidden="true" className="tone-icon" />
        {badge ? <span aria-hidden="true" className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-600" /> : null}
      </button>
      {open && (
        // The padding, not a margin, makes the 12px gap part of the pop-out, so moving the pointer across it keeps it open.
        <div className="absolute left-full top-0 z-50 pl-3">
          <div id={`rail-${entry.id}`} className="surface-glass-strong w-52 rounded-xl p-2">
            <p className="px-2 pb-1 text-[11px] font-semibold text-content-subtle">{entry.label}</p>
            {children.map((child) => <NavLeafLink key={child.id} leaf={child} nested pathname={pathname} onNavigate={onNavigate} />)}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * A folded group: an accordion that every click toggles, including while you are on one of its
 * pages. Arriving at one of its pages opens it (see Sidebar); a folded group that holds the
 * current page keeps the accent so you can still see where you are.
 */
function NavParent({ entry, collapsed, pathname, badge, noun, open, onToggle, onNavigate }: {
  entry: NavEntry; collapsed: boolean; pathname: string; badge?: number; noun?: string; open: boolean; onToggle: () => void; onNavigate?: () => void;
}) {
  if (collapsed) return <RailFlyout entry={entry} pathname={pathname} badge={badge} noun={noun} onNavigate={onNavigate} />;
  const Icon = entry.icon;
  const children = entry.children ?? [];
  const childActive = children.some((child) => leafActive(child, pathname));
  const expanded = open;
  return (
    <div>
      <button type="button" aria-expanded={expanded} aria-controls={`nav-${entry.id}`} data-active={childActive ? "true" : undefined} onClick={onToggle}
        className={clsx("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors duration-fast ease-standard",
          childActive
            ? expanded ? "font-semibold text-content hover:bg-surface-3/70" : "tone-soft font-semibold text-content"
            : "text-content-muted hover:bg-surface-3/70 hover:text-content")}>
        <Icon size={18} aria-hidden="true" className="shrink-0 tone-icon" />
        <span className="min-w-0 flex-1 truncate text-left">{entry.label}</span>
        {badge && noun ? <CountBadge count={badge} noun={noun} /> : null}
        <ChevronDown size={14} aria-hidden="true" className={clsx("shrink-0 text-content-subtle transition-transform duration-base ease-standard", !expanded && "-rotate-90")} />
      </button>
      <div id={`nav-${entry.id}`} hidden={!expanded} className="ml-[1.375rem] mt-0.5 space-y-0.5 border-l border-line pl-2.5">
        {children.map((child) => <NavLeafLink key={child.id} leaf={child} nested pathname={pathname} onNavigate={onNavigate} />)}
      </div>
    </div>
  );
}

export const Sidebar = () => {
  const industry = useWorkspaceIndustry();
  const { collapsed, toggle, mobileOpen, setMobileOpen } = useSidebarStore();
  const asideRef = useRef<HTMLElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const isDesktop = useIsDesktop();
  const drawerOpen = !isDesktop && mobileOpen;
  const closeMobile = () => setMobileOpen(false);
  // Rail collapse is a desktop concept; the mobile drawer always shows full nav.
  const c = collapsed && !mobileOpen;

  const { data: decisionData } = useQuery({
    queryKey: ["decisions", industry, "open", "sidebar"],
    queryFn: () => decisionsApi.list({ status: "open", limit: 200 }),
    staleTime: 30_000,
    retry: false,
  });
  const openDecisionCount = decisionData?.decisions.length ?? 0;
  const riskCount = decisionData?.decisions.filter((decision) => {
    const cover = decision.inputs.days_of_cover;
    return decision.urgency === "critical" || decision.urgency === "high" ||
      (typeof cover === "number" && typeof decision.inputs.lead_time_days === "number" && cover <= decision.inputs.lead_time_days);
  }).length ?? 0;
  const { pathname } = useLocation();
  const role = useAuthStore((s) => s.role);
  const groups = navForIndustry(industry, role);
  const [openGroups, setOpenGroups] = useState<string[]>(() => initialOpenGroups(groups, pathname));
  const toggleGroup = (id: string) => setOpenGroups((ids) => {
    const next = ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id];
    writeOpenGroups(next);
    return next;
  });
  // Entering a group's page from outside the group opens it once; after that the person's
  // clicks decide. Staying in the group, or reloading on it, keeps their choice.
  const currentGroup = groupOfPath(groups, pathname);
  useEffect(() => {
    const entered = currentGroup !== null && currentGroup !== readLastGroup();
    writeLastGroup(currentGroup);
    if (!entered) return;
    setOpenGroups((ids) => {
      if (ids.includes(currentGroup)) return ids;
      const next = [...ids, currentGroup];
      writeOpenGroups(next);
      return next;
    });
  }, [currentGroup]);
  const badgeFor = (entry: NavEntry) => entry.badge === "decisions" ? openDecisionCount : entry.badge === "risk" ? riskCount : undefined;
  const renderEntry = (entry: NavEntry) => entry.children
    ? <NavParent key={entry.id} entry={entry} collapsed={c} pathname={pathname} badge={badgeFor(entry)} noun={entry.badge && BADGE_NOUN[entry.badge]} open={openGroups.includes(entry.id)} onToggle={() => toggleGroup(entry.id)} onNavigate={closeMobile} />
    : <NavLeafLink key={entry.id} leaf={entry} icon={entry.icon} collapsed={c} pathname={pathname} badge={badgeFor(entry)} noun={entry.badge && BADGE_NOUN[entry.badge]} onNavigate={closeMobile} />;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "/") {
        e.preventDefault();
        toggle();
      }
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [toggle, setMobileOpen]);

  // Accessible drawer (deep audit F11): on open, remember the opener and move
  // focus inside; the page behind becomes inert. On close, restore focus. A
  // closed drawer on mobile is inert so it cannot be tabbed into off-screen.
  useEffect(() => {
    const aside = asideRef.current;
    const main = document.getElementById("app-main-column");
    if (isDesktop) {
      aside?.removeAttribute("inert");
      aside?.removeAttribute("aria-hidden");
      main?.removeAttribute("inert");
      return;
    }
    if (mobileOpen) {
      openerRef.current = document.activeElement as HTMLElement | null;
      aside?.removeAttribute("inert");
      aside?.removeAttribute("aria-hidden");
      main?.setAttribute("inert", "");
      // Nothing in the drawer is a text field now: focus the drawer itself so
      // the focus trap and Escape/Tab handling start from inside it.
      window.setTimeout(() => asideRef.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus(), 0);
      return;
    }
    aside?.setAttribute("inert", "");
    aside?.setAttribute("aria-hidden", "true");
    main?.removeAttribute("inert");
    const opener = openerRef.current;
    openerRef.current = null;
    if (opener?.isConnected) opener.focus();
  }, [mobileOpen, isDesktop]);

  const trapFocus = (event: React.KeyboardEvent<HTMLElement>) => {
    if (!drawerOpen || event.key !== "Tab" || !asideRef.current) return;
    // Only controls that can actually take focus count: the desktop-only
    // Collapse button is display:none here, and using it as the wrap point let
    // Tab escape the drawer.
    // Safari < 17.4 lacks checkVisibility; a display:none element has no boxes.
    const all = Array.from(asideRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    const shown = all.filter((el) =>
      typeof el.checkVisibility === "function" ? el.checkVisibility() : el.getClientRects().length > 0,
    );
    // No element reporting a box means no layout information at all: use every control.
    const items = shown.length ? shown : all;
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !asideRef.current.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !asideRef.current.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  };

  // Swipe-left to close on mobile
  useEffect(() => {
    if (!mobileOpen) return;
    let startX = 0;
    const onTouchStart = (e: TouchEvent) => { startX = e.touches[0].clientX; };
    const onTouchEnd = (e: TouchEvent) => {
      const dx = e.changedTouches[0].clientX - startX;
      if (dx < -50) setMobileOpen(false); // swipe left ≥50px closes
    };
    document.addEventListener("touchstart", onTouchStart, { passive: true });
    document.addEventListener("touchend", onTouchEnd, { passive: true });
    return () => {
      document.removeEventListener("touchstart", onTouchStart);
      document.removeEventListener("touchend", onTouchEnd);
    };
  }, [mobileOpen, setMobileOpen]);

  return (
    <>
      {/* Mobile backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm lg:hidden animate-fade-in"
          onClick={closeMobile}
          aria-hidden
        />
      )}
      <aside
        ref={asideRef}
        aria-label="Main navigation"
        onKeyDown={trapFocus}
        className={clsx(
          "flex shrink-0 flex-col transition-all duration-300 ease-in-out",
          // Mobile drawer: stronger glass over the page.
          "fixed inset-y-0 left-0 z-50 h-screen w-[264px] surface-glass-strong",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
          // Desktop: a floating frosted panel with a 10px inset (spec 5.2).
          "lg:relative lg:z-20 lg:my-2.5 lg:ml-2.5 lg:h-[calc(100%-1.25rem)] lg:w-[var(--sb-w)] lg:translate-x-0 lg:rounded-2xl lg:surface-glass",
        )}
        style={{ ["--sb-w" as string]: collapsed ? "72px" : "244px" }}
      >
      {/* Logo. Same height as the floating top bar (h-14), and the same px-4
          gutter as the cards below. */}
      <div
        className={clsx(
          "relative flex h-14 shrink-0 items-center justify-center border-b border-line transition-all duration-300",
          c ? "px-3" : "px-4 gap-3",
        )}
      >
        {c ? (
          <LogoMark
            size={36}
            variant="tile"
            className="shrink-0 rounded-xl shadow-md"
          />
        ) : (
          <BrandLogo height={22} className="animate-slide-in" />
        )}
        {drawerOpen && (
          <button
            type="button"
            onClick={closeMobile}
            aria-label="Close navigation"
            className="absolute right-3 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-content-muted hover:bg-surface-3 hover:text-content lg:hidden"
          >
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Navigation: groups from src/config/navigation.ts, forecasting first */}
      <nav className={clsx("flex-1 px-3 py-2", c ? "overflow-visible" : "overflow-y-auto overflow-x-hidden")}>
        {groups.filter((group) => group.placement === "main").map((group) => (
          <div key={group.id} className={clsx("space-y-0.5", `tone-${group.tone}`)}>
            {group.label && (c
              ? <div aria-hidden="true" className="mx-2 my-2.5 border-t border-line" />
              : <p className="px-3 pb-1.5 pt-4 text-[11px] font-semibold text-content-subtle">{group.label}</p>)}
            {group.entries.map(renderEntry)}
          </div>
        ))}
      </nav>

      {/* Footer: data and settings, then Collapse */}
      <div className="flex flex-col gap-0.5 border-t border-line p-3">
        {groups.filter((group) => group.placement === "footer").map((group) => (
          <div key={group.id} className={clsx("flex flex-col gap-0.5", `tone-${group.tone}`)}>{group.entries.map(renderEntry)}</div>
        ))}

        <button
          onClick={toggle}
          className={clsx(
            "group relative hidden lg:flex items-center rounded-xl text-sm font-medium text-content-muted hover:text-content hover:bg-surface-3 transition-all duration-150 tactile-press",
            c ? "justify-center h-10 w-10 mx-auto" : "gap-3 px-3 py-2.5 w-full",
          )}
          title={c ? "Expand sidebar (Ctrl + /)" : "Collapse sidebar (Ctrl + /)"}
          aria-label={c ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!c}
        >
          {c ? <ChevronRight size={18} className="shrink-0" aria-hidden="true" /> : <ChevronLeft size={18} className="shrink-0" aria-hidden="true" />}
          {!c && <span className="animate-slide-in">Collapse</span>}
        </button>

        {!c && <BuildStamp />}
      </div>
      </aside>
    </>
  );
};

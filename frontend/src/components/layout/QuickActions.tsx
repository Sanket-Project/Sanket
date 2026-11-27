import clsx from "clsx";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { exportApi } from "@/api/export";
import { allDestinations } from "@/config/navigation";
import { useCatalogSearch } from "@/hooks/useCatalogSearch";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { useDialogFocus } from "@/components/ui/useDialogFocus";
import { useAuthStore } from "@/stores/auth";
import { useQuickActions } from "@/stores/quickActions";
import { useSidebarStore } from "@/stores/sidebar";
import { useTheme } from "@/stores/theme";
import {
  Boxes, ChevronLeft, ChevronRight, Download, LogOut, Moon, Package, Play, RefreshCw, Search, Sun, Upload, type AppIcon,
} from "@/components/ui/icons";

interface QuickItem { id: string; label: string; hint?: string; meta?: string; icon: AppIcon; keywords?: string[]; run: () => void }
interface QuickSection { id: string; label: string; items: QuickItem[] }

const KBD = "rounded-md border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] text-content-muted";

function Highlight({ text, query }: { text: string; query: string }) {
  const at = query ? text.toLowerCase().indexOf(query) : -1;
  if (at < 0) return <>{text}</>;
  return <>{text.slice(0, at)}<mark className="rounded bg-accent-soft px-0.5 text-inherit">{text.slice(at, at + query.length)}</mark>{text.slice(at + query.length)}</>;
}

/** Ctrl/⌘K anywhere in the workspace opens quick actions (spec §5.4). */
export function QuickActions() {
  const open = useQuickActions((s) => s.open);
  const setOpen = useQuickActions((s) => s.setOpen);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // event.code covers keyboard layouts where the K key types another letter.
      const isK = event.key.toLowerCase() === "k" || event.code === "KeyK";
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && isK) {
        event.preventDefault();
        useQuickActions.getState().toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return open ? <QuickActionsDialog onClose={() => setOpen(false)} /> : null;
}

function QuickActionsDialog({ onClose }: { onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  useDialogFocus(true, onClose, panel);
  const navigate = useNavigate();
  const industry = useWorkspaceIndustry();
  const { logout, role } = useAuthStore();
  const dark = useTheme((s) => s.dark);
  const collapsed = useSidebarStore((s) => s.collapsed);
  const [query, setQuery] = useState("");
  // The highlighted option is remembered by id, so results arriving above it never move it under the person.
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const search = useCatalogSearch(query);
  const listId = useId();
  const q = query.trim().toLowerCase();
  const searching = q.length >= 2;

  const go = (to: string, state?: Record<string, unknown>) => () => navigate(to, state ? { state } : undefined);
  const actions: QuickItem[] = [
    { id: "action:run-hybrid", label: "Run hybrid forecast", hint: "Adjust the forecast with the latest market trends (a scenario)", icon: Play, keywords: ["scenario", "trends"], run: go("/workspace/forecasts/hybrid", { autoRun: true }) },
    { id: "action:refresh-brief", label: "Refresh dashboard brief", hint: "Reload decisions, stock and the forecast", icon: RefreshCw, keywords: ["reload"], run: go("/workspace", { refreshBrief: true }) },
    { id: "action:upload-sales", label: "Upload sales data", hint: "CSV or Excel", icon: Upload, keywords: ["import", "csv", "excel", "file"], run: go("/workspace/integrations", { openConnector: "csv_upload" }) },
    { id: "action:export-forecast", label: "Download forecast (Excel)", hint: "The saved forecast as a spreadsheet", icon: Download, keywords: ["export", "excel", "xlsx", "spreadsheet"],
      run: () => { void exportApi.forecastXlsx(industry).catch(() => toast.error("The forecast could not be downloaded. Open Forecasts to check the saved forecast.")); } },
    { id: "action:theme", label: dark ? "Switch to light mode" : "Switch to dark mode", icon: dark ? Sun : Moon, keywords: ["theme", "appearance"], run: () => useTheme.getState().toggle() },
    { id: "action:rail", label: collapsed ? "Expand navigation" : "Collapse navigation", icon: collapsed ? ChevronRight : ChevronLeft, keywords: ["sidebar"], run: () => useSidebarStore.getState().toggle() },
    { id: "action:sign-out", label: "Sign out", icon: LogOut, keywords: ["log out", "logout"], run: () => { navigate("/login", { replace: true }); void logout(); } },
  ];
  const pages: QuickItem[] = allDestinations(industry, role).map((d) => ({ id: `page:${d.id}`, label: d.label, meta: d.groupLabel, icon: d.icon, keywords: d.keywords, run: go(d.to) }));
  const named = (item: QuickItem) => item.label.toLowerCase().includes(q);
  const matches = (item: QuickItem) => !q || named(item) || (item.keywords ?? []).some((k) => k.toLowerCase().includes(q));
  // An item whose own name contains the query outranks one that only lists it as a keyword.
  const ranked = (items: QuickItem[]) => {
    const hits = items.filter(matches);
    return q ? [...hits.filter(named), ...hits.filter((item) => !named(item))] : hits;
  };
  const skuItems: QuickItem[] = (search.result?.skus ?? []).map((s) => ({
    id: `sku:${s.id}`, label: s.sku_code, hint: s.is_active ? s.product_name : `${s.product_name} · inactive`, meta: "SKU", icon: Package, run: go(`/workspace/skus/${s.id}`),
  }));
  const productItems: QuickItem[] = (search.result?.products ?? []).map((p) => ({
    id: `product:${p.id}`, label: p.name, hint: [p.external_id, `${p.sku_count} SKU${p.sku_count === 1 ? "" : "s"}`].filter(Boolean).join(" · "), meta: "Product", icon: Boxes, run: go(`/workspace/products/${p.id}`),
  }));
  const sections: QuickSection[] = (searching
    ? [{ id: "skus", label: "SKUs", items: skuItems }, { id: "products", label: "Products", items: productItems },
       { id: "pages", label: "Go to", items: ranked(pages) }, { id: "actions", label: "Actions", items: ranked(actions) }]
    : [{ id: "actions", label: "Actions", items: ranked(actions) }, { id: "pages", label: "Go to", items: ranked(pages) }]
  ).filter((section) => section.items.length > 0);
  const flat = sections.flatMap((section) => section.items);
  const keyed = activeKey ? flat.findIndex((item) => item.id === activeKey) : -1;
  const current = flat.length ? (keyed >= 0 ? keyed : 0) : -1;
  const optionId = (item: QuickItem) => `${listId}-${item.id.replace(/[^\w-]/g, "_")}`;
  const activeId = current >= 0 ? optionId(flat[current]) : undefined;
  // aria-activedescendant does not scroll the list, so keep the highlighted option in view for sighted keyboard users.
  useEffect(() => {
    if (!activeId) return;
    document.getElementById(activeId)?.scrollIntoView?.({ block: "nearest" });
  }, [activeId]);
  const choose = (item: QuickItem) => { onClose(); item.run(); };

  const status = searching
    ? search.status === "loading" ? "Searching SKUs and products…"
      : search.status === "error" ? "SKU and product search is unavailable. Pages and actions still work."
      : search.status === "done" && !skuItems.length && !productItems.length ? `No SKU or product matches “${query.trim()}”.`
      : null
    : q && !flat.length ? `Nothing matches “${query.trim()}”.` : null;
  const announcement = !searching ? "" : search.status === "error" ? "Search unavailable"
    : search.status === "done" ? `${flat.length} result${flat.length === 1 ? "" : "s"}` : "";

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-start justify-center px-4 pt-[12vh]">
      <div aria-hidden="true" className="absolute inset-0 bg-[rgb(20_24_40/0.18)] animate-fade-in" onClick={onClose} />
      <div ref={panel} role="dialog" aria-modal="true" aria-label="Quick actions"
        className="surface-glass-strong relative flex max-h-[76vh] w-full max-w-[600px] flex-col overflow-hidden rounded-2xl animate-slide-up">
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search size={18} aria-hidden="true" className="shrink-0 text-content-subtle" />
          <input
            role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
            aria-activedescendant={activeId}
            aria-label="Search pages, SKUs, products or actions" placeholder="Search pages, SKUs, products or actions…"
            value={query}
            onChange={(event) => { setQuery(event.target.value); setActiveKey(null); }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") { event.preventDefault(); if (flat.length) setActiveKey(flat[(current + 1) % flat.length].id); }
              else if (event.key === "ArrowUp") { event.preventDefault(); if (flat.length) setActiveKey(flat[(current - 1 + flat.length) % flat.length].id); }
              else if (event.key === "Enter") { event.preventDefault(); if (current >= 0) choose(flat[current]); }
            }}
            className="h-14 min-w-0 flex-1 bg-transparent text-[15px] text-content outline-none placeholder:text-content-subtle"
          />
          <kbd className={KBD}>Esc</kbd>
        </div>
        <div id={listId} role="listbox" aria-label="Results" className="min-h-0 flex-1 overflow-y-auto p-2">
          {sections.map((section) => (
            <div key={section.id} role="group" aria-label={section.label}>
              <p aria-hidden="true" className="px-3 pb-1 pt-3 text-[11px] font-semibold text-content-subtle">{section.label}</p>
              {section.items.map((item) => {
                const index = flat.indexOf(item);
                const selected = index === current;
                const Icon = item.icon;
                return (
                  <div key={item.id} id={optionId(item)} role="option" aria-selected={selected}
                    onMouseMove={() => { if (!selected) setActiveKey(item.id); }}
                    onClick={() => choose(item)}
                    className={clsx("flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-content", selected && "bg-accent-soft")}>
                    <span className={clsx("grid h-8 w-8 shrink-0 place-items-center rounded-lg", selected ? "bg-accent text-accent-fg" : "bg-surface-3 text-content-muted")}>
                      <Icon size={16} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium"><Highlight text={item.label} query={q} /></span>
                      {item.hint && <span className="block truncate text-xs text-content-subtle"><Highlight text={item.hint} query={q} /></span>}
                    </span>
                    {item.meta && <span className="shrink-0 text-xs text-content-subtle">{item.meta}</span>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        {status && <p className="border-t border-line px-4 py-2.5 text-xs text-content-muted">{status}</p>}
        <div className="flex items-center gap-4 border-t border-line px-4 py-2.5 text-xs text-content-subtle">
          <span><kbd className={KBD}>↑</kbd> <kbd className={KBD}>↓</kbd> move</span>
          <span><kbd className={KBD}>↵</kbd> open</span>
          <span><kbd className={KBD}>Esc</kbd> close</span>
        </div>
        <p role="status" aria-live="polite" className="sr-only">{announcement}</p>
      </div>
    </div>,
    document.body,
  );
}

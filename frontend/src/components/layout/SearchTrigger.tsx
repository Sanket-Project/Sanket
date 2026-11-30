import { Search } from "@/components/ui/icons";
import { useQuickActions } from "@/stores/quickActions";
import { isApplePlatform, shortcutLabel } from "@/utils/platform";

/** The top bar's small search box (spec §5.3). It opens quick actions; it is not a field itself. */
export function SearchTrigger() {
  const setOpen = useQuickActions((s) => s.setOpen);
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      aria-label="Search or jump to"
      aria-haspopup="dialog"
      aria-keyshortcuts={isApplePlatform() ? "Meta+K" : "Control+K"}
      className="focus-ring inline-flex h-9 min-w-9 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-line bg-surface/60 px-2.5 text-sm text-content-subtle transition-colors duration-fast ease-standard hover:border-line-strong hover:text-content md:w-56 md:justify-start lg:w-64"
    >
      <Search size={15} aria-hidden="true" className="shrink-0" />
      <span className="hidden min-w-0 truncate md:inline">Search or jump to…</span>
      {/* The hint needs the wider lg box; below it the label alone fills the trigger. */}
      <kbd className="ml-auto hidden shrink-0 rounded-md border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] text-content-muted lg:inline">{shortcutLabel("K")}</kbd>
    </button>
  );
}

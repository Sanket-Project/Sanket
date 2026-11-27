import { useQuery } from "@tanstack/react-query";
import { industryApi } from "@/api/industry";
import { Cpu, Pill, Shirt, Sprout, Wrench, type AppIcon } from "@/components/ui/icons";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import type { IndustryCode } from "@/types/api";

const INDUSTRY: Record<IndustryCode, { label: string; Icon: AppIcon }> = {
  fashion: { label: "Fashion & Apparel", Icon: Shirt },
  electronics: { label: "Consumer Electronics", Icon: Cpu },
  pharma: { label: "Pharmaceuticals", Icon: Pill },
  agrocenter: { label: "Agrocenter", Icon: Sprout },
  hardware: { label: "Tools & Hardware", Icon: Wrench },
};

/**
 * Names the workspace's industry and company in the header.
 *
 * Replaces the industry switcher. A workspace is scoped to one industry, so
 * there is nothing to switch to -- and the dropdown listed all five by name,
 * which is exactly what an authenticated user must not see. This is the same
 * information without the affordance: it tells you where you are, and offers no
 * way to be somewhere else.
 */
export const WorkspaceIndustryBadge = () => {
  const industry = useWorkspaceIndustry();
  const { label, Icon } = INDUSTRY[industry];
  // The company name is a nicety: while it loads, or if the call fails, the
  // badge simply shows the industry on its own.
  const workspace = useQuery({
    queryKey: ["workspace-name"],
    queryFn: industryApi.workspace,
    staleTime: 10 * 60_000,
    retry: false,
  });
  const company = workspace.data?.name;

  return (
    <div className="inline-flex min-w-0 items-center gap-2 sm:gap-3 select-none">
      <span
        className="hidden sm:grid place-items-center h-9 w-9 rounded-xl bg-accent-soft text-accent shrink-0"
      >
        <Icon size={14} aria-hidden="true" />
      </span>
      <div className="min-w-0 leading-none">
        <p className="text-[9px] font-bold uppercase tracking-widest text-content-subtle">
          Workspace
        </p>
        <h4 className="max-w-[150px] truncate font-sans text-xs font-semibold text-content mt-1.5">
          {label}
        </h4>
        {company && (
          <p className="max-w-[150px] truncate text-[11px] text-content-muted mt-1" title={company}>
            {company}
          </p>
        )}
      </div>
    </div>
  );
};

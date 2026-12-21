import { useQuery } from "@tanstack/react-query";
import { industryApi } from "@/api/industry";

const initials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((word) => word.charAt(0)).join("").toUpperCase();

/**
 * The company's name in the header, with its initials standing in for a logo:
 * a workspace has no logo to upload yet. Renders nothing until the name is
 * known, and nothing if it cannot be loaded.
 */
export const CompanyIdentity = () => {
  const workspace = useQuery({
    queryKey: ["workspace-name"],
    queryFn: industryApi.workspace,
    staleTime: 10 * 60_000,
    retry: false,
  });
  const company = workspace.data?.name;
  if (!company) return null;

  return (
    <div role="group" aria-label="Company" className="inline-flex min-w-0 items-center gap-2 select-none" title={company}>
      <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl tone-bronze tone-soft tone-icon text-xs font-bold tracking-wide">
        {initials(company)}
      </span>
      <span className="sr-only max-w-[220px] truncate text-sm font-semibold text-content md:not-sr-only">{company}</span>
    </div>
  );
};

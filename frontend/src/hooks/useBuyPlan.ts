import { useQuery } from '@tanstack/react-query';
import { buyingSheetApi, type Horizon } from '@/api/buyingSheet';
import { useWorkspaceIndustry } from '@/hooks/useWorkspaceIndustry';

/** The horizon the Buying sheet opens with. The dashboard uses it too, so both share one cache entry. */
export const BUY_PLAN_HORIZON: Horizon = 45;

/** The Buying sheet's own query, so the dashboard and the sheet always show the same plan. */
export function useBuyPlan() {
  const industry = useWorkspaceIndustry();
  return useQuery({
    queryKey: ['buying-sheet', industry, BUY_PLAN_HORIZON],
    queryFn: () => buyingSheetApi.get(BUY_PLAN_HORIZON),
    retry: false,
  });
}

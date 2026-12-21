import { useQuery } from "@tanstack/react-query";
import { forwardRef, useImperativeHandle } from "react";

import { invitesApi } from "@/api/onboarding";
import { InviteManager } from "@/components/team/InviteManager";
import type { StepHandle, StepProps } from "./types";

export const StepTeam = forwardRef<StepHandle, StepProps>(function StepTeam(
  { nextStep, thisStep, save },
  ref,
) {
  // Shares the ["invites"] query with InviteManager; read here only for the step's meta.
  const { data } = useQuery({ queryKey: ["invites"], queryFn: invitesApi.list });

  useImperativeHandle(ref, () => ({
    submit: async () => {
      await save({
        mark_step: thisStep,
        current_step: nextStep,
        step_meta: { invited: data?.invites.length ?? 0 },
      });
      return true;
    },
  }));

  return (
    <InviteManager
      surface="solid"
      emptyDescription="Invite teammates now or do it later from Settings. You can keep going either way."
    />
  );
});

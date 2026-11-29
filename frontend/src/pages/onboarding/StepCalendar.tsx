import { useQuery } from "@tanstack/react-query";
import { forwardRef, useImperativeHandle, useRef } from "react";
import toast from "react-hot-toast";
import { planningApi } from "@/api/onboarding";
import { PlanningSettingsForm, type PlanningFormHandle } from "@/components/settings/PlanningSettingsForm";
import { getErrorMessage } from "@/utils/errors";
import type { StepHandle, StepProps } from "./types";

/**
 * Onboarding step 3: the planning settings. The server answers with what
 * SANKET uses right now (the industry's horizon and the engine's defaults
 * until saved), so there is nothing to seed or second-guess here.
 */
export const StepCalendar = forwardRef<StepHandle, StepProps>(function StepCalendar({ nextStep, thisStep, save }, ref) {
  const { data, isError, refetch } = useQuery({ queryKey: ["planning", "config"], queryFn: planningApi.getConfig });
  const form = useRef<PlanningFormHandle>(null);

  useImperativeHandle(ref, () => ({
    submit: async () => (form.current ? form.current.submit() : false),
  }));

  if (isError) {
    return (
      <div role="alert" className="text-sm text-content-muted">
        Couldn't load your planning settings.{" "}
        <button type="button" className="font-semibold text-accent hover:underline" onClick={() => void refetch()}>Retry</button>
      </div>
    );
  }
  if (!data) return <p className="text-sm text-content-subtle">Loading planning settings…</p>;

  return (
    <PlanningSettingsForm
      value={data}
      formRef={form}
      onSubmit={async (body) => {
        try {
          await planningApi.updateConfig(body);
          await save({ mark_step: thisStep, current_step: nextStep, step_meta: { horizon_weeks: body.horizon_weeks } });
        } catch (e) {
          toast.error(getErrorMessage(e, "Could not save the planning settings"));
          throw e;
        }
      }}
    />
  );
});

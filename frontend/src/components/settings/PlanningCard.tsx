import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import toast from "react-hot-toast";
import { Save } from "@/components/ui/icons";
import { planningApi } from "@/api/onboarding";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { getErrorMessage } from "@/utils/errors";
import type { PlanningConfigUpdate } from "@/types/api";
import { PlanningSettingsForm, type PlanningFormHandle } from "./PlanningSettingsForm";

/** Settings → Industry: the same planning form onboarding uses. */
export function PlanningCard() {
  const qc = useQueryClient();
  const config = useQuery({ queryKey: ["planning", "config"], queryFn: planningApi.getConfig });
  const form = useRef<PlanningFormHandle>(null);
  const [error, setError] = useState<string | null>(null);
  const update = useMutation({
    mutationFn: (body: PlanningConfigUpdate) => planningApi.updateConfig(body),
    onSuccess: (saved) => {
      qc.setQueryData(["planning", "config"], saved);
      void qc.invalidateQueries({ queryKey: ["industry-profile"] });
      void qc.invalidateQueries({ queryKey: ["industry", "profile"] });
      toast.success("Planning settings saved");
    },
  });

  return (
    <Card title="Planning" description="What ordering and forecasting use for this workspace.">
      {config.isError ? (
        <p role="alert" className="text-sm text-content-muted">Couldn't load the planning settings.</p>
      ) : !config.data ? (
        <p className="text-sm text-content-subtle">Loading…</p>
      ) : (
        <div className="space-y-4">
          {!config.data.saved && (
            <p className="text-xs text-content-subtle">Not saved yet — these are the values ordering uses today.</p>
          )}
          <PlanningSettingsForm
            value={config.data}
            formRef={form}
            onSubmit={async (body) => {
              setError(null);
              try {
                await update.mutateAsync(body);
              } catch (e) {
                setError(getErrorMessage(e, "Could not save the planning settings"));
                throw e;
              }
            }}
          />
          {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
          <Button size="sm" icon={<Save size={14} aria-hidden="true" />} loading={update.isPending} onClick={() => void form.current?.submit()}>
            Save planning settings
          </Button>
        </div>
      )}
    </Card>
  );
}

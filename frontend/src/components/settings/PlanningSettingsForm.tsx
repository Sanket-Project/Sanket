import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useImperativeHandle, type Ref } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import type { PlanningConfig, PlanningConfigUpdate } from "@/types/api";

const schema = z.object({
  horizon_weeks: z.number().int().min(1).max(52),
  service_level_pct: z.number().min(50).max(99.9),
  review_cadence: z.enum(["weekly", "biweekly", "monthly"]),
});
type Values = z.infer<typeof schema>;

export interface PlanningFormHandle {
  submit: () => Promise<boolean>;
}

interface Props {
  value: PlanningConfig;
  industryLabel?: string;
  onSubmit: (body: PlanningConfigUpdate) => Promise<void>;
  formRef?: Ref<PlanningFormHandle>;
}

const toValues = (c: PlanningConfig): Values => ({
  horizon_weeks: c.horizon_weeks,
  service_level_pct: Math.round(c.service_level * 1000) / 10,
  review_cadence: c.review_cadence,
});

/** The planning settings ordering and forecasting use. Shared by onboarding and Settings. */
export function PlanningSettingsForm({ value, industryLabel, onSubmit, formRef }: Props) {
  const { register, handleSubmit, reset, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: toValues(value),
  });
  useEffect(() => reset(toValues(value)), [value, reset]);

  useImperativeHandle(formRef, () => ({
    submit: () =>
      new Promise<boolean>((resolve) => {
        void handleSubmit(
          async (v) => {
            try {
              await onSubmit({
                horizon_weeks: v.horizon_weeks,
                service_level: Math.round(v.service_level_pct * 10) / 1000,
                review_cadence: v.review_cadence,
              });
              resolve(true);
            } catch {
              resolve(false);
            }
          },
          () => resolve(false),
        )();
      }),
  }));

  return (
    <form className="space-y-4" onSubmit={(e) => e.preventDefault()}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Input
          label="Forecast horizon (weeks)"
          hint={`How far ahead each plan looks.${industryLabel ? ` ${industryLabel} usually plans ${value.industry_default_horizon_weeks} weeks.` : ""}`}
          type="number" min={1} max={52}
          error={errors.horizon_weeks && "Enter 1 to 52 weeks"}
          {...register("horizon_weeks", { valueAsNumber: true })}
        />
        <Input
          label="Service level (%)"
          hint="How often you want to have stock when a customer asks. Higher means more stock."
          type="number" step="0.1" min={50} max={99.9}
          error={errors.service_level_pct && "Enter 50 to 99.9"}
          {...register("service_level_pct", { valueAsNumber: true })}
        />
        <Select label="How often you place orders" {...register("review_cadence")}>
          <option value="weekly">Every week</option>
          <option value="biweekly">Every two weeks</option>
          <option value="monthly">Every month</option>
        </Select>
      </div>
      <p className="text-xs text-content-subtle">Weeks run Monday to Sunday.</p>
    </form>
  );
}

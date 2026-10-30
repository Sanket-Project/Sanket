import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
} from "react";
import { useForm } from "react-hook-form";
import toast from "react-hot-toast";
import { z } from "zod";

import { industryApi } from "@/api/industry";
import { planningApi } from "@/api/onboarding";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { getErrorMessage } from "@/utils/errors";
import type { StepHandle, StepProps } from "./types";

/** Last-resort default, used only until the industry profile resolves. */
const DEFAULT_HORIZON_WEEKS = 13;

const schema = z.object({
  calendar: z.object({
    fiscal_year_start_month: z.number().int().min(1).max(12),
    period: z.enum(["weekly", "monthly"]),
    week_start: z.enum(["monday", "sunday"]),
    horizon_weeks: z.number().int().min(1).max(104),
  }),
  rules: z.object({
    min_history_weeks: z.number().int().min(0).max(520),
    default_service_level: z.number().min(0.5).max(0.999),
    review_cadence: z.enum(["weekly", "biweekly", "monthly"]),
  }),
});

type FormValues = z.infer<typeof schema>;

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export const StepCalendar = forwardRef<StepHandle, StepProps>(function StepCalendar(
  { nextStep, thisStep, save },
  ref,
) {
  const { data } = useQuery({ queryKey: ["planning", "config"], queryFn: planningApi.getConfig });

  // Step 1 advertises the industry's horizon on the card the user just picked
  // ("52-wk horizon" for Pharmaceuticals, StepIndustry.tsx:109). This step used
  // to hardcode 13 for every industry, so the wizard contradicted itself two
  // screens apart and quietly wrote the wrong horizon (docs/audit/02 P1-7).
  // `effective_horizon` is the resolved value, including any tenant override.
  const { data: profile } = useQuery({
    queryKey: ["industry", "profile"],
    queryFn: industryApi.profile,
    staleTime: 5 * 60_000,
  });
  const industryHorizon = profile?.effective_horizon;

  const { register, handleSubmit, reset, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      calendar: {
        fiscal_year_start_month: 1,
        period: "weekly",
        week_start: "monday",
        horizon_weeks: DEFAULT_HORIZON_WEEKS,
      },
      rules: { min_history_weeks: 8, default_service_level: 0.95, review_cadence: "weekly" },
    },
  });

  useEffect(() => {
    // A saved planning config always wins — the tenant chose it deliberately.
    // Otherwise seed from the industry so the field agrees with step 1.
    if (data) {
      reset(data as FormValues);
    } else if (industryHorizon) {
      reset((prev) => ({
        ...prev,
        calendar: { ...prev.calendar, horizon_weeks: industryHorizon },
      }));
    }
  }, [data, industryHorizon, reset]);

  useImperativeHandle(ref, () => ({
    submit: () =>
      new Promise<boolean>((resolve) => {
        void handleSubmit(
          async (vals) => {
            try {
              await planningApi.updateConfig(vals);
              await save({
                mark_step: thisStep,
                current_step: nextStep,
                step_meta: { horizon_weeks: vals.calendar.horizon_weeks },
              });
              resolve(true);
            } catch (e) {
              toast.error(getErrorMessage(e, "Could not save the planning calendar"));
              resolve(false);
            }
          },
          () => resolve(false),
        )();
      }),
  }));

  return (
    <form className="space-y-6" onSubmit={(e) => e.preventDefault()}>
      <section>
        <h3 className="mb-3 font-heading text-sm font-semibold tracking-tight text-content">
          Calendar
        </h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Fiscal year starts" {...register("calendar.fiscal_year_start_month", { valueAsNumber: true })}>
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>{m}</option>
            ))}
          </Select>
          <Select label="Planning period" {...register("calendar.period")}>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
          </Select>
          <Select label="Week starts on" {...register("calendar.week_start")}>
            <option value="monday">Monday</option>
            <option value="sunday">Sunday</option>
          </Select>
          <Input label="Forecast horizon (weeks)" hint="How far ahead each plan looks" type="number" min={1} max={104} error={errors.calendar?.horizon_weeks && "Enter 1 to 104 weeks"} {...register("calendar.horizon_weeks", { valueAsNumber: true })} />
        </div>
      </section>

      <section>
        <h3 className="mb-3 font-heading text-sm font-semibold tracking-tight text-content">
          Planning rules
        </h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Min. history (weeks)" hint="Minimum data before forecasting a SKU" type="number" min={0} max={520} error={errors.rules?.min_history_weeks && "Enter 0 to 520 weeks"} {...register("rules.min_history_weeks", { valueAsNumber: true })} />
          <Input label="Service level" hint="Target fill rate (0.50–0.999)" type="number" step="0.01" min={0.5} max={0.999} error={errors.rules?.default_service_level && "Enter 0.50 to 0.999"} {...register("rules.default_service_level", { valueAsNumber: true })} />
          <Select label="Review cadence" {...register("rules.review_cadence")}>
            <option value="weekly">Weekly</option>
            <option value="biweekly">Bi-weekly</option>
            <option value="monthly">Monthly</option>
          </Select>
        </div>
      </section>
    </form>
  );
});

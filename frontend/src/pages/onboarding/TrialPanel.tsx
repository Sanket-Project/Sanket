import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Clock, Sparkles } from "@/components/ui/icons";
import { Button } from "@/components/ui/Button";
import type { SubscriptionSummary } from "@/api/billing";
import { FREE_TRIAL_DAYS } from "@/utils/trial";

interface Props {
  /** undefined while unknown; null when the workspace has never had a subscription. */
  subscription: SubscriptionSummary | null | undefined;
  canStart: boolean;
  starting: boolean;
  onStart: () => void;
}

const PlansLink = () => (
  <Link to="/workspace/billing" className="inline-flex items-center rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-accent-fg hover:opacity-90">
    Choose a plan
  </Link>
);

/**
 * Step 5's answer to a 402. Forecasts are behind the paywall by policy ("you
 * can put data in, you cannot get anything out"), so this offers the way
 * through instead of calling the paywall an engine outage.
 */
export function TrialPanel({ subscription, canStart, starting, onStart }: Props) {
  let title: string;
  let body: string;
  let action: ReactNode;
  if (subscription) {
    title = subscription.is_free_trial ? "Your free trial has ended" : "Choose a plan";
    body = subscription.is_free_trial
      ? "Your free trial has ended. Choose a plan to build forecasts."
      : "Choose a plan to build forecasts.";
    action = <PlansLink />;
  } else if (canStart) {
    title = "Start your free trial";
    body = `Your workspace is set up. Start your free ${FREE_TRIAL_DAYS}-day trial to build your first forecast. No card needed.`;
    action = (
      <Button icon={<Sparkles size={15} aria-hidden="true" />} loading={starting} onClick={onStart}>
        Start free trial
      </Button>
    );
  } else {
    title = "Free trial not started";
    body = "Ask your workspace owner to start the free trial.";
    action = null;
  }

  return (
    <div className="rounded-2xl border border-line bg-surface p-6">
      <div className="flex items-start gap-4">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent">
          <Clock size={22} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-heading text-base font-semibold tracking-tight text-content">{title}</h3>
          <p className="mt-1 text-sm leading-relaxed text-content-subtle">{body}</p>
          {action && <div className="mt-4">{action}</div>}
        </div>
      </div>
    </div>
  );
}

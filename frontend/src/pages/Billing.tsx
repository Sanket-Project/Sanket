import { PageHeader } from "@/components/ui/PageHeader";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Gauge } from "@/components/ui/icons";
import toast from "react-hot-toast";
import { billingApi, type Plan } from "@/api/billing";
import { BILLING_CONTACT, PAID_PLANS_BY_TEAM, billingMailto } from "@/utils/billingContact";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Input } from "@/components/ui/Input";
import { MetricTile } from "@/components/ui/MetricTile";
import { Modal } from "@/components/ui/Modal";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { LoadingState, QueryBoundary } from "@/components/ui/StateViews";
import { fmtNumber } from "@/utils/format";
import { getErrorMessage, isServerError } from "@/utils/errors";

// Plan prices are set in INR, independent of the app's USD/INR display toggle.
const inrFmt = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

export const BillingPage = () => {
  const cents = (n: number) => inrFmt.format(n / 100);
  const qc = useQueryClient();
  const [pickPlan, setPickPlan] = useState<Plan | null>(null);
  const [email, setEmail] = useState("");
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const plansQuery = useQuery({
    queryKey: ["billing", "plans"],
    queryFn: billingApi.listPlans,
  });
  const subscription = useQuery({
    queryKey: ["billing", "subscription"],
    queryFn: billingApi.getSubscription,
  });
  const usage = useQuery({
    queryKey: ["billing", "usage"],
    queryFn: billingApi.usage,
  });
  const { data: plans } = plansQuery;
  // undefined means unknown; only null is the server saying there is no subscription.
  const { data: sub } = subscription;
  // A new workspace gets the plan's free trial. Anything else is refused with
  // 409 and the team-activation message, which the toast shows as is.
  const subscribe = useMutation({
    mutationFn: (body: { plan_id: string; billing_email: string }) =>
      billingApi.startSubscription(body),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["billing"] });
      setPickPlan(null);
      if (r.status === "trialing") {
        toast.success("Your free trial is active. Welcome aboard!");
      } else {
        toast(PAID_PLANS_BY_TEAM);
      }
    },
    onError: (e: unknown) => {
      if (!isServerError(e)) {
        toast.error(getErrorMessage(e, "Could not start the trial"));
      }
    },
  });

  const cancel = useMutation({
    mutationFn: () => billingApi.cancel(true),
    onSuccess: () => {
      toast.success("Cancellation scheduled for period end");
      qc.invalidateQueries({ queryKey: ["billing"] });
      setShowCancelConfirm(false);
    },
    onError: (e: unknown) => {
      toast.error(getErrorMessage(e, "Could not schedule the cancellation"));
    },
  });

  const activePlanId = sub?.plan_id;

  return (
    <div className="space-y-3">
      <PageHeader title="Billing" description="Your plan, trial and usage." />

      {/* Current subscription */}
      <Card title="Current subscription">
        <QueryBoundary query={subscription} loading={<LoadingState rows={2} label="Loading subscription" />} errorTitle="Couldn't load your subscription" retryLabel="Retry subscription">
          {(current) => current ? (
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-xl font-semibold text-content">
                    {plans?.find((p) => p.id === current.plan_id)?.display_name ?? current.plan_id}
                  </span>
                  <Badge
                    variant={
                      current.status === "active" || current.status === "trialing"
                        ? "success"
                        : current.status === "past_due"
                        ? "warning"
                        : "danger"
                    }
                  >
                    {current.status}
                  </Badge>
                  {current.cancel_at_period_end && (
                    <Badge variant="warning">Ends {new Date(current.current_period_end).toLocaleDateString()}</Badge>
                  )}
                </div>
                <div className="text-sm text-content-muted font-medium">
                  Current period: {new Date(current.current_period_start).toLocaleDateString()} →{" "}
                  {new Date(current.current_period_end).toLocaleDateString()}
                </div>
              </div>
              <div className="flex gap-2">
                {!current.cancel_at_period_end && current.status !== "cancelled" && (
                  <Button variant="danger" onClick={() => setShowCancelConfirm(true)}>
                    Cancel at period end
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className="text-sm text-content-muted font-medium">
              No active subscription. Pick a plan below to start its free trial.
            </div>
          )}
        </QueryBoundary>
      </Card>

      <Card title="Current period usage">
        <QueryBoundary query={usage} loading={<LoadingState rows={2} label="Loading usage" />} errorTitle="Couldn't load usage" retryLabel="Retry usage">
          {(current) => (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {Object.entries(current.meters).map(([meter, m]) => (
                <MetricTile
                  key={meter}
                  icon={<Gauge size={16} aria-hidden="true" />}
                  label={meter.replace(/_/g, " ")}
                  value={fmtNumber(m.used)}
                  provenance="recorded"
                  tone={m.limit == null ? "default" : m.pct >= 1 ? "danger" : m.pct >= 0.8 ? "warning" : "default"}
                  hint={m.limit == null ? "No limit" : (
                    <span className="block">
                      <span className="block">of {fmtNumber(m.limit)}</span>
                      <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-surface-3">
                        <span className={`block h-full ${m.pct >= 1 ? "bg-rose-500" : m.pct >= 0.8 ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${Math.min(100, m.pct * 100)}%` }} />
                      </span>
                    </span>
                  )}
                />
              ))}
            </div>
          )}
        </QueryBoundary>
      </Card>

      {/* Plans */}
      <Card title={sub ? "Plans" : "Available plans"}>
        <p className="mb-3 text-sm text-content-muted">
          {PAID_PLANS_BY_TEAM} Email{" "}
          <a className="underline font-semibold" href={billingMailto("Switch on a paid plan")}>
            {BILLING_CONTACT}
          </a>{" "}
          to switch one on or change plans.
        </p>
        <QueryBoundary query={plansQuery} loading={<LoadingState rows={3} label="Loading plans" />} errorTitle="Couldn't load plans" retryLabel="Retry plans">
          {(loaded) => (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              {loaded.map((p) => {
                const isCurrent = p.id === activePlanId;
                return (
                  <div
                    key={p.id}
                    className={`relative p-6 rounded-2xl border ${
                      isCurrent ? "border-accent bg-accent-soft" : "border-line bg-surface"
                    }`}
                  >
                    {isCurrent && (
                      <Badge variant="primary" className="absolute top-4 right-4">
                        Current Plan
                      </Badge>
                    )}
                    <div className="text-lg font-bold text-content leading-tight">{p.display_name}</div>
                    <div className="text-3xl font-semibold text-content mt-2 tracking-tight">
                      {p.base_price_cents > 0 ? cents(p.base_price_cents) : "Custom"}
                      {p.base_price_cents > 0 && (
                        <span className="text-xs font-normal text-content-subtle tracking-normal font-sans ml-1">/{p.billing_interval}</span>
                      )}
                    </div>
                    <ul className="mt-5 space-y-2 text-xs font-medium text-content-muted">
                      {Object.entries(p.included_quotas).slice(0, 5).map(([k, v]) => (
                        <li key={k} className="flex items-center gap-2">
                          <Check size={14} aria-hidden="true" className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span className="capitalize">
                            {fmtNumber(v as number)} {k.replace(/_/g, " ")}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {!isCurrent && (sub ? (
                      // Changing plans is the team's job: there is no payment provider.
                      <a className="btn-secondary w-full mt-6 text-center" href={billingMailto(`Switch to ${p.display_name}`)}>
                        Ask our team
                      </a>
                    ) : (
                      <Button
                        className="w-full mt-6"
                        variant={p.tier === "scale" ? "primary" : "secondary"}
                        // undefined means the subscription has not loaded: never
                        // offer a trial on an unknown answer.
                        disabled={sub === undefined}
                        title={sub === undefined ? "Your subscription has not loaded yet" : undefined}
                        onClick={() => setPickPlan(p)}
                      >
                        Start free trial
                      </Button>
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </QueryBoundary>
      </Card>

      {/* Enterprise CTA */}
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-lg font-bold text-content">Enterprise</span>
              <Badge variant="primary">Custom</Badge>
            </div>
            <p className="text-sm text-content-muted max-w-lg">
              Need custom SLAs, SSO, dedicated infrastructure, GxP compliance workflows, or volume pricing?
              Our enterprise team will scope a contract around your requirements.
            </p>
            <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-content-muted">
              {[
                "Unlimited SKUs",
                "SSO / SAML",
                "Dedicated infra",
                "GxP audit trails",
                "SLA guarantees",
                "Priority support",
              ].map((f) => (
                <li key={f} className="flex items-center gap-1.5">
                  <Check size={12} aria-hidden="true" className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                  {f}
                </li>
              ))}
            </ul>
          </div>
          <a
            href="mailto:enterprise@sanket-supply.com?subject=Enterprise%20Enquiry"
            className="btn-secondary shrink-0"
          >
            Contact sales
          </a>
        </div>
      </Card>

      {/* Subscribe Modal */}
      <Modal
        open={!!pickPlan}
        title={`Start a free trial of ${pickPlan?.display_name ?? ""}`}
        onClose={() => setPickPlan(null)}
      >
        <div className="space-y-2">
          <p className="text-sm text-content-muted">
            Your 14-day free trial starts now, with no card needed.
            {pickPlan && pickPlan.base_price_cents > 0 && (
              <> After the trial the plan is <strong className="text-content">{inrFmt.format(pickPlan.base_price_cents / 100)}/{pickPlan.billing_interval}</strong>, switched on by our team.</>
            )}
          </p>
          <Input
            label="Billing email"
            type="email"
            placeholder="you@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setPickPlan(null)}>Cancel</Button>
            <Button
              variant="primary"
              loading={subscribe.isPending}
              disabled={!/^\S+@\S+\.\S+$/.test(email)}
              onClick={() => {
                if (pickPlan) {
                  subscribe.mutate({
                    plan_id: pickPlan.id,
                    billing_email: email,
                  });
                }
              }}
            >
              Start free trial
            </Button>
          </div>
        </div>
      </Modal>

      {/* Cancel confirmation */}
      <ConfirmDialog
        open={showCancelConfirm}
        title="Cancel subscription?"
        message={
          <p className="text-sm text-content-muted">
            Your subscription will remain active until the end of the current billing period, then cancel automatically. You can resubscribe at any time.
          </p>
        }
        confirmLabel="Cancel at period end"
        tone="danger"
        loading={cancel.isPending}
        onConfirm={() => cancel.mutate()}
        onClose={() => setShowCancelConfirm(false)}
      />
    </div>
  );
};

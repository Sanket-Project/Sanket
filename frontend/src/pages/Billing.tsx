import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CreditCard, Check } from "lucide-react";
import toast from "react-hot-toast";
import { billingApi, type Plan } from "@/api/billing";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { PageLoader } from "@/components/ui/Spinner";
import { fmtNumber } from "@/utils/format";

// Billing is always shown in INR — Razorpay charges the fixed INR plan amount
// configured in the dashboard, independent of the app's USD/INR display toggle.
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

  const { data: plans, isLoading: l1 } = useQuery({
    queryKey: ["billing", "plans"],
    queryFn: billingApi.listPlans,
  });
  const { data: sub, isLoading: l2 } = useQuery({
    queryKey: ["billing", "subscription"],
    queryFn: billingApi.getSubscription,
  });
  const { data: usage } = useQuery({
    queryKey: ["billing", "usage"],
    queryFn: billingApi.usage,
  });

  const subscribe = useMutation({
    mutationFn: (body: { plan_id: string; billing_email: string }) =>
      billingApi.startSubscription(body),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["billing"] });
      setPickPlan(null);
      if (r.short_url) {
        // Redirect to Razorpay's hosted page to authorize the mandate / pay.
        toast.success("Redirecting to Razorpay to confirm payment…");
        window.location.href = r.short_url;
      } else {
        toast.success("Subscription started");
      }
    },
    onError: (e: { response?: { data?: { detail?: string } } }) => {
      toast.error(e?.response?.data?.detail ?? "Failed");
    },
  });

  const cancel = useMutation({
    mutationFn: () => billingApi.cancel(true),
    onSuccess: () => {
      toast.success("Cancellation scheduled for period end");
      qc.invalidateQueries({ queryKey: ["billing"] });
    },
  });

  const portal = useMutation({
    mutationFn: () => billingApi.portalSession(window.location.href),
    onSuccess: (r) => {
      window.location.href = r.url;
    },
  });

  if (l1 || l2) return <PageLoader />;

  const activePlanId = sub?.plan_id;

  return (
    <div className="space-y-6">
      <div className="animate-fade-in stagger-1">
        <h1 className="text-3xl font-bold tracking-tight text-slate-800">Billing</h1>
        <p className="text-slate-500 mt-1">
          Manage your subscription, usage, and payment method.
        </p>
      </div>

      {/* Current subscription */}
      <Card title="Current subscription" className="animate-fade-in stagger-2">
        {sub ? (
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xl font-semibold text-slate-800">
                  {plans?.find((p) => p.id === sub.plan_id)?.display_name ?? sub.plan_id}
                </span>
                <Badge
                  variant={
                    sub.status === "active" || sub.status === "trialing"
                      ? "success"
                      : sub.status === "past_due"
                      ? "warning"
                      : "danger"
                  }
                >
                  {sub.status}
                </Badge>
                {sub.cancel_at_period_end && (
                  <Badge variant="warning">Ends {new Date(sub.current_period_end).toLocaleDateString()}</Badge>
                )}
              </div>
              <div className="text-sm text-slate-500 font-medium">
                Current period: {new Date(sub.current_period_start).toLocaleDateString()} →{" "}
                {new Date(sub.current_period_end).toLocaleDateString()}
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                icon={<CreditCard size={14} />}
                loading={portal.isPending}
                onClick={() => portal.mutate()}
              >
                Manage payment
              </Button>
              {!sub.cancel_at_period_end && sub.status !== "cancelled" && (
                <Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate()}>
                  Cancel at period end
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="text-sm text-slate-500 font-medium">
            No active subscription. Pick a plan below to start.
          </div>
        )}
      </Card>

      {/* Usage */}
      {usage && (
        <Card title="Current period usage" className="animate-fade-in stagger-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {Object.entries(usage.meters).map(([meter, m]) => (
              <div key={meter} className="p-4 rounded-xl bg-white/70 border border-slate-200/60 shadow-sm transition-all duration-200 hover:-translate-y-px hover:shadow-md">
                <div className="text-xs uppercase tracking-wider text-slate-400 font-bold">
                  {meter.replace(/_/g, " ")}
                </div>
                <div className="flex items-baseline justify-between mt-1">
                  <span className="text-2xl font-bold text-slate-800">
                    {fmtNumber(m.used)}
                  </span>
                  <span className="text-xs text-slate-400 font-medium">
                    {m.limit != null ? `/ ${fmtNumber(m.limit)}` : "unlimited"}
                  </span>
                </div>
                {m.limit != null && (
                  <div className="mt-2 h-1.5 w-full bg-slate-200/60 rounded-full overflow-hidden">
                    <div
                      className={
                        m.pct >= 1 ? "bg-rose-500 h-full" : m.pct >= 0.8 ? "bg-amber-500 h-full" : "bg-emerald-500 h-full"
                      }
                      style={{ width: `${Math.min(100, m.pct * 100)}%` }}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Plans */}
      <Card title={sub ? "Switch plan" : "Available plans"} className="animate-fade-in stagger-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {plans?.map((p) => {
            const isCurrent = p.id === activePlanId;
            return (
              <div
                key={p.id}
                className={`relative p-6 rounded-2xl border transition-all duration-300 hover:scale-[1.01] hover:shadow-lg ${
                  isCurrent
                    ? "border-violet-400 bg-violet-50/5 ring-4 ring-violet-500/10 shadow-sm"
                    : "border-slate-200/90 bg-white/70 hover:border-slate-350"
                }`}
              >
                {isCurrent && (
                  <Badge variant="primary" className="absolute top-4 right-4 text-[10px] font-bold uppercase tracking-wider">
                    Current Plan
                  </Badge>
                )}
                <div className="text-lg font-bold text-slate-800 leading-tight">{p.display_name}</div>
                <div className="text-3xl font-extrabold text-slate-800 mt-2 tracking-tight">
                  {p.base_price_cents > 0 ? cents(p.base_price_cents) : "Custom"}
                  {p.base_price_cents > 0 && (
                    <span className="text-xs font-normal text-slate-400 tracking-normal font-sans ml-1">/{p.billing_interval}</span>
                  )}
                </div>
                <ul className="mt-5 space-y-2 text-xs font-medium text-slate-500">
                  {Object.entries(p.included_quotas).slice(0, 5).map(([k, v]) => (
                    <li key={k} className="flex items-center gap-2">
                      <Check size={14} className="text-emerald-500 shrink-0" />
                      <span className="capitalize">
                        {fmtNumber(v as number)} {k.replace(/_/g, " ")}
                      </span>
                    </li>
                  ))}
                </ul>
                {!isCurrent && (
                  <Button
                    className="w-full mt-6"
                    variant={p.tier === "scale" ? "primary" : "secondary"}
                    onClick={() => setPickPlan(p)}
                  >
                    {sub ? "Switch" : "Subscribe"}
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      <Modal
        open={!!pickPlan}
        onClose={() => setPickPlan(null)}
        title={`Start ${pickPlan?.display_name ?? ""}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPickPlan(null)}>
              Cancel
            </Button>
            <Button
              loading={subscribe.isPending}
              disabled={!email || !pickPlan}
              onClick={() => {
                if (!pickPlan) return;
                subscribe.mutate({ plan_id: pickPlan.id, billing_email: email });
              }}
            >
              Start subscription
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-600 mb-4">
          A 14-day trial begins immediately. You'll be taken to Razorpay to
          authorize your payment method — you won't be charged until the trial ends.
        </p>
        <Input
          label="Billing email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
      </Modal>
    </div>
  );
};

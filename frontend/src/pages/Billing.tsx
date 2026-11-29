import { PageHeader } from "@/components/ui/PageHeader";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CreditCard, Check } from "@/components/ui/icons";
import toast from "react-hot-toast";
import { billingApi, type Plan } from "@/api/billing";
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
import { openRazorpayCheckout } from "@/utils/razorpay";
import { blocksNewPlan, daysLeft } from "@/utils/trial";
import { RazorpayCheckoutButton } from "@/components/billing/RazorpayCheckoutButton";

/** Validate that a redirect URL comes from a trusted payment provider domain. */
const ALLOWED_REDIRECT_HOSTS = [
  "rzp.io",
  "razorpay.com",
  "api.razorpay.com",
  "checkout.razorpay.com",
];

function isSafeRedirectUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      ALLOWED_REDIRECT_HOSTS.some(
        (host) => parsed.hostname === host || parsed.hostname.endsWith(`.${host}`)
      )
    );
  } catch {
    return false;
  }
}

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
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  // Payment taken but activation failed — needs a persistent recovery path.
  const [verifyFailed, setVerifyFailed] = useState(false);
  // Covers the Razorpay SDK script fetch, not just the API call, so the button
  // doesn't go idle during the dead air before the modal appears.
  const [openingCheckout, setOpeningCheckout] = useState(false);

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
  const { data: config } = useQuery({
    queryKey: ["billing", "config"],
    queryFn: billingApi.getConfig,
  });

  const verify = useMutation({
    mutationFn: (body: {
      razorpay_subscription_id: string;
      razorpay_payment_id: string;
      razorpay_signature: string;
    }) => billingApi.verifySubscription(body),
    onSuccess: () => {
      setVerifyFailed(false);
      toast.success("Payment verified! Subscription activated.");
      qc.invalidateQueries({ queryKey: ["billing"] });
    },
    onError: (e: unknown) => {
      // See SubscriptionGate: the customer may have been charged already, so
      // this needs a persistent recovery path, not a transient toast.
      setVerifyFailed(true);
      toast.error(getErrorMessage(e, "Payment verification failed"));
    },
  });
  // Stable across renders, so the return-from-checkout effect runs once.
  const verifyPayment = verify.mutate;

  // Handle redirect back from Razorpay hosted page
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paymentId = params.get("razorpay_payment_id");
    const subId = params.get("razorpay_subscription_id");
    const sig = params.get("razorpay_signature");

    if (paymentId && subId && sig) {
      // Clear the signature from the URL immediately — before the mutation,
      // not after it succeeds. See SubscriptionGate for the full rationale.
      window.history.replaceState({}, document.title, window.location.pathname);

      verifyPayment({
        razorpay_payment_id: paymentId,
        razorpay_subscription_id: subId,
        razorpay_signature: sig,
      });
    }
  }, [verifyPayment]);

  const subscribe = useMutation({
    mutationFn: (body: { plan_id: string; billing_email: string }) =>
      billingApi.startSubscription(body),
    onSuccess: async (r) => {
      qc.invalidateQueries({ queryKey: ["billing"] });
      setPickPlan(null);

      // A trial needs no payment — the server has already granted it.
      if (r.status === "trialing") {
        toast.success("Your free trial is active. Welcome aboard!");
        return;
      }

      // Try opening Razorpay JS SDK Checkout Popup if key is configured
      if (config?.configured && config.key_id && r.razorpay_subscription_id) {
        setOpeningCheckout(true);
        try {
          const opened = await openRazorpayCheckout({
            keyId: config.key_id,
            subscriptionId: r.razorpay_subscription_id,
            planName: pickPlan?.display_name || "Subscription",
            billingEmail: email,
            onSuccess: (res) => {
              verify.mutate(res);
            },
            onDismiss: () => {
              toast("Payment cancelled — no charge was made.");
            },
          });
          if (opened) return;
        } finally {
          setOpeningCheckout(false);
        }
      }

      // Fallback to Razorpay Hosted Page redirect
      if (r.short_url) {
        if (!isSafeRedirectUrl(r.short_url)) {
          toast.error("Payment redirect URL failed validation — contact support");
          console.warn("Blocked unsafe billing redirect:", r.short_url);
          return;
        }
        toast.success("Redirecting to Razorpay to confirm payment…");
        window.location.href = r.short_url;
        return;
      }

      // No checkout modal and no hosted page: we could not collect payment.
      // This previously reported success, which is how an unpaid subscription
      // came to look like a completed purchase.
      console.error("No payment route available for subscription", r.id, "status:", r.status);
      toast.error(
        "We couldn't open the payment page. Your subscription is not active — please retry or contact support.",
      );
    },
    onError: (e: unknown) => {
      if (!isServerError(e)) {
        toast.error(getErrorMessage(e, "Failed to start subscription"));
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

  const portal = useMutation({
    mutationFn: () => billingApi.portalSession(window.location.href),
    onSuccess: (r) => {
      // Validate the redirect URL is a known Razorpay domain before navigating
      if (!isSafeRedirectUrl(r.url)) {
        toast.error("Portal redirect URL failed validation — contact support");
        console.warn("Blocked unsafe portal redirect:", r.url);
        return;
      }
      window.location.href = r.url;
    },
    onError: (e: unknown) => {
      toast.error(getErrorMessage(e, "Could not open payment management"));
    },
  });

  // Mirrors the server: only a live paid subscription blocks buying a plan.
  const blocked = blocksNewPlan(sub);
  const activePlanId = blocked ? sub?.plan_id : undefined;

  return (
    <div className="space-y-6">
      <PageHeader title="Billing" description="Manage your subscription, usage, and payment method." />

      {/* Payment went through at Razorpay but we could not activate. Sticky,
          because "you were charged and nothing happened" needs a route to a
          human, not a toast that vanishes. */}
      {verifyFailed && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-600 dark:text-rose-400"
        >
          <strong className="block mb-1">Payment received, activation pending.</strong>
          We couldn't confirm your payment automatically. If you were charged, please don't pay
          again — this usually reconciles within a few minutes. If your plan still shows as
          inactive after that, contact{" "}
          <a className="underline font-semibold" href="mailto:billing@sanket-supply.com">
            billing@sanket-supply.com
          </a>
          .
        </div>
      )}

      {/* Current subscription */}
      <Card title="Current subscription">
        <QueryBoundary query={subscription} loading={<LoadingState rows={2} label="Loading subscription" />} errorTitle="Couldn't load your subscription" retryLabel="Retry subscription">
          {(current) => current ? (
            <div className="flex items-center justify-between flex-wrap gap-4">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-xl font-semibold text-content">
                    {plans?.find((p) => p.id === current.plan_id)?.display_name ?? current.plan_id}
                  </span>
                  {current.is_free_trial ? (
                    <Badge variant="success">Free trial</Badge>
                  ) : (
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
                  )}
                  {current.cancel_at_period_end && (
                    <Badge variant="warning">Ends {new Date(current.current_period_end).toLocaleDateString()}</Badge>
                  )}
                </div>
                <div className="text-sm text-content-muted font-medium">
                  {current.is_free_trial
                    ? new Date(current.current_period_end) > new Date()
                      ? `${daysLeft(current)} days left · ends ${new Date(current.current_period_end).toLocaleDateString()}`
                      : `Ended ${new Date(current.current_period_end).toLocaleDateString()}`
                    : `Current period: ${new Date(current.current_period_start).toLocaleDateString()} → ${new Date(current.current_period_end).toLocaleDateString()}`}
                </div>
              </div>
              {!current.is_free_trial && (
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    icon={<CreditCard size={14} aria-hidden="true" />}
                    loading={portal.isPending}
                    onClick={() => portal.mutate()}
                  >
                    Manage payment
                  </Button>
                  {!current.cancel_at_period_end && current.status !== "cancelled" && (
                    <Button variant="danger" onClick={() => setShowCancelConfirm(true)}>
                      Cancel at period end
                    </Button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="text-sm text-content-muted font-medium">
              No active subscription. Pick a plan below to start.
            </div>
          )}
        </QueryBoundary>
      </Card>

      <Card title="Current period usage">
        <QueryBoundary query={usage} loading={<LoadingState rows={2} label="Loading usage" />} errorTitle="Couldn't load usage" retryLabel="Retry usage">
          {(current) => (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {Object.entries(current.meters).map(([meter, m]) => (
                <MetricTile
                  key={meter}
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
      <Card title={blocked ? "Switch plan" : sub ? "Choose a plan" : "Available plans"}>
        <QueryBoundary query={plansQuery} loading={<LoadingState rows={3} label="Loading plans" />} errorTitle="Couldn't load plans" retryLabel="Retry plans">
          {(loaded) => (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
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
                    {!isCurrent && (
                      <Button
                        className="w-full mt-6"
                        variant={p.tier === "scale" ? "primary" : "secondary"}
                        // Switching plans isn't implemented server-side — starting a
                        // second subscription now returns 409 rather than silently
                        // stacking one. Say so instead of offering a dead action.
                        disabled={sub === undefined || blocked}
                        title={
                          blocked
                            ? "Cancel your current subscription before switching plans"
                            : sub === undefined
                            ? "Your subscription has not loaded yet"
                            : undefined
                        }
                        onClick={() => setPickPlan(p)}
                      >
                        {blocked ? "Cancel current plan to switch" : "Subscribe"}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </QueryBoundary>
      </Card>

      {/* Enterprise CTA */}
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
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

      {/* Standard Web Checkout (One-Time / Custom Orders) */}
      <Card title="Standard Web Checkout">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="text-sm font-bold text-content">
              Direct Order Checkout
            </div>
            <p className="text-xs text-content-muted mt-1 max-w-xl">
              Test or execute Razorpay Standard Checkout order creation and instant cryptographic signature verification directly from this workspace.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <RazorpayCheckoutButton
              amount={50000}
              currency="INR"
              description="SANKET Supply Chain Optimization Order"
              prefill={{ email }}
              onSuccess={() => {
                qc.invalidateQueries({ queryKey: ["billing"] });
              }}
            >
              Test Standard Checkout (₹500)
            </RazorpayCheckoutButton>
          </div>
        </div>
      </Card>

      {/* Subscribe Modal */}
      <Modal
        open={!!pickPlan}
        title={`Subscribe to ${pickPlan?.display_name ?? ""}`}
        onClose={() => setPickPlan(null)}
      >
        <div className="space-y-4">
          <p className="text-sm text-content-muted">
            You'll be redirected to Razorpay to complete payment.
            {pickPlan && pickPlan.base_price_cents > 0 && (
              <> Amount: <strong className="text-content">{inrFmt.format(pickPlan.base_price_cents / 100)}/{pickPlan.billing_interval}</strong>.</>
            )}
          </p>
          {sub?.is_free_trial && (
            <p className="text-sm text-content-muted">Billing starts today. Your free trial ends when this plan activates.</p>
          )}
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
              loading={subscribe.isPending || openingCheckout}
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
              Proceed to payment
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

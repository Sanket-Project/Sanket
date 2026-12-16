import { useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Lock, Sparkles, Clock, Shield } from "@/components/ui/icons";
import toast from "react-hot-toast";
import { billingApi } from "@/api/billing";
import { BILLING_CONTACT, PAID_PLANS_BY_TEAM, billingMailto } from "@/utils/billingContact";
import { useAuthStore } from "@/stores/auth";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { BrandLogo } from "@/components/ui/Logo";
import { getErrorMessage, isServerError } from "@/utils/errors";

const isConflict = (e: unknown) =>
  (e as { response?: { status?: number } })?.response?.status === 409;

/** Inline contact line: there is no payment provider, the team switches paid plans on. */
const TeamContact = () => (
  <>
    {PAID_PLANS_BY_TEAM} Email{" "}
    <a className="underline font-semibold" href={billingMailto("Switch on a paid plan")}>
      {BILLING_CONTACT}
    </a>{" "}
    to continue.
  </>
);

export const SubscriptionGate = ({ children }: { children: React.ReactNode }) => {
  const location = useLocation();
  const { email: userEmail, logout } = useAuthStore();
  const qc = useQueryClient();
  const [billingEmail, setBillingEmail] = useState(userEmail || "");
  const [selectedPlan, setSelectedPlan] = useState<{ id: string } | null>(null);
  const [billingCycle, setBillingCycle] = useState<"monthly" | "yearly">("monthly");
  // The server refused a paid plan (409): the trial is used and the team
  // switches paid plans on. Sticky, because the user needs the contact route.
  const [refusal, setRefusal] = useState<string | null>(null);

  const [showEnterpriseModal, setShowEnterpriseModal] = useState(false);
  const [contactName, setContactName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [companySize, setCompanySize] = useState("");
  const [contactMessage, setContactMessage] = useState("");

  // 1. Fetch subscription status
  const { data: sub, isLoading: isSubLoading } = useQuery({
    queryKey: ["billing", "subscription"],
    queryFn: billingApi.getSubscription,
    staleTime: 60_000,
  });

  // 2. Start a plan. A new workspace gets the plan's free trial; anything
  // else is refused with 409 and handled by the team.
  const subscribe = useMutation({
    mutationFn: (body: { plan_id: string; billing_email: string }) =>
      billingApi.startSubscription(body),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["billing"] });
      setSelectedPlan(null);
      if (r.status === "trialing") {
        toast.success("Your 14-day free trial is active. Welcome aboard!");
      } else {
        setRefusal(PAID_PLANS_BY_TEAM);
      }
    },
    onError: (e: unknown) => {
      setSelectedPlan(null);
      if (isConflict(e)) {
        setRefusal(getErrorMessage(e, PAID_PLANS_BY_TEAM));
        return;
      }
      // 5xx responses are surfaced once by the API interceptor.
      if (!isServerError(e)) {
        toast.error(getErrorMessage(e, "Could not start the trial"));
      }
    },
  });

  // Bypass on billing page so the user can manage subscriptions
  if (location.pathname === "/workspace/billing") {
    return <>{children}</>;
  }

  // Loading state
  if (isSubLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-canvas">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-line border-t-[var(--accent)]" />
      </div>
    );
  }

  const now = new Date();
  const isTrialActive = sub && sub.status === "trialing" && new Date(sub.current_period_end) > now;
  const isTrialExpired = sub && sub.status === "trialing" && new Date(sub.current_period_end) <= now;

  // Check if active subscription exists and is not expired
  const hasAccess = sub && (sub.status === "active" || isTrialActive);

  if (hasAccess) {
    return <>{children}</>;
  }

  // Otherwise, show the blocking SubscriptionGate overlay
  const handleSelectPlan = (planId: string) => {
    setRefusal(null);
    setSelectedPlan({ id: planId });
  };

  const handleConfirmSubscription = (e: React.FormEvent) => {
    e.preventDefault();
    if (!billingEmail) {
      toast.error("Please enter a valid billing email");
      return;
    }
    if (selectedPlan) {
      subscribe.mutate({
        plan_id: selectedPlan.id,
        billing_email: billingEmail,
      });
    }
  };

  const handleEnterpriseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactName || !companyName || !companySize || !contactMessage) {
      toast.error("Please fill in all required fields");
      return;
    }
    
    const emailTo = "enterprise@sanket-supply.com";
    const subject = encodeURIComponent(`Enterprise Custom Plan Enquiry - ${companyName}`);
    const bodyText = `Hello SANKET Enterprise Sales Team,

I would like to enquire about the Enterprise Custom plan for our workspace.

Here are our details:
- Contact Name: ${contactName}
- Work Email: ${userEmail || "Not provided"}
- Company Name: ${companyName}
- Expected SKUs: ${companySize}

Forecasting & Inventory Requirements:
${contactMessage}

Best regards,
${contactName}`;

    const body = encodeURIComponent(bodyText);
    const mailtoUrl = `mailto:${emailTo}?subject=${subject}&body=${body}`;

    window.location.href = mailtoUrl;

    toast.success("Opening email client to send your enquiry!");
    setShowEnterpriseModal(false);
    
    setContactName("");
    setCompanyName("");
    setCompanySize("");
    setContactMessage("");
  };

  const hasTrialHistory = !!sub;

  const overlayContent = (
    <div className="absolute inset-0 z-[15] flex items-start justify-center bg-surface/70 dark:bg-surface/85 backdrop-blur-xl overflow-y-auto p-4 md:p-6 lg:pl-[calc(var(--sidebar-w)+24px)] lg:pt-[84px] lg:pr-[20px] lg:pb-[28px] select-none no-scrollbar">
      <style>{`
        .no-scrollbar::-webkit-scrollbar {
          display: none !important;
        }
        .no-scrollbar {
          -ms-overflow-style: none !important;
          scrollbar-width: none !important;
        }
      `}</style>
      <div className="w-full max-w-5xl rounded-2xl surface-glass-strong p-5 md:p-6 flex flex-col items-center justify-center text-center animate-fade-in my-auto">

        {/* Brand + Lock icon header */}
        <div className="flex items-center gap-2.5 mb-3">
          <BrandLogo height={24} />
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/10 text-amber-500 ml-1">
            <Lock size={16} />
          </span>
        </div>

        <h1 className="text-2xl md:text-[1.7rem] font-semibold tracking-tight text-content font-heading leading-tight">
          Activate Your SANKET Workspace
        </h1>
        <p className="text-sm text-content-muted mt-1.5 max-w-xl leading-relaxed">
          Predictive forecasting, signal tracking, and inventory optimization require an active subscription. Choose a plan to unlock access.
        </p>

        {/* Warning alerts */}
        {refusal ? (
          <div
            role="alert"
            className="mt-4 w-full max-w-2xl bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs rounded-xl p-3 text-left"
          >
            {refusal}{" "}
            <a className="underline font-semibold" href={billingMailto("Switch on a paid plan")}>
              {BILLING_CONTACT}
            </a>
          </div>
        ) : isTrialExpired ? (
          <div className="mt-4 w-full max-w-2xl bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs rounded-xl p-3 text-center">
            <strong>Your 14-day free trial has ended.</strong> <TeamContact />
          </div>
        ) : sub && !hasAccess ? (
          <div className="mt-4 w-full max-w-2xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs rounded-xl p-3 text-center">
            <strong>No active plan.</strong> <TeamContact />
          </div>
        ) : null}

        {/* Billing Cycle Toggle */}
        <div className="flex justify-center items-center gap-3 mt-3 mb-2">
          <span className={`text-xs font-semibold ${billingCycle === "monthly" ? "text-content" : "text-content-muted"}`}>
            Bill Monthly
          </span>
          <button
            onClick={() => setBillingCycle(c => c === "monthly" ? "yearly" : "monthly")}
            role="switch"
            aria-checked={billingCycle === "yearly"}
            aria-label="Toggle yearly billing"
            className={`relative w-12 h-6 rounded-full transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
              billingCycle === "yearly" ? "bg-emerald-500" : "bg-surface-3 dark:bg-surface-3"
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-surface shadow-md transition-transform duration-200 ${
                billingCycle === "yearly" ? "translate-x-6" : ""
              }`}
            />
          </button>
          <span className={`text-xs font-semibold flex items-center gap-1.5 ${billingCycle === "yearly" ? "text-content" : "text-content-muted"}`}>
            Bill Yearly
            <span className="bg-emerald-500/25 text-emerald-500 dark:text-emerald-400 text-[10px] font-bold px-1.5 py-0.5 rounded-full animate-bounce">
              Save 16%
            </span>
          </span>
        </div>

        {/* Pricing Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 w-full mt-4 text-left">
          
          {/* Option 1: 14-day Free Trial */}
          {/* `pointer-events-none` hid this card's used-trial state from
              keyboard and screen-reader users: the button stayed in the tab
              order but could not be reached or announced as unavailable.
              `aria-disabled` on the container plus the already-`disabled`
              button communicates it to everyone. */}
          <div
            aria-disabled={hasTrialHistory || undefined}
            className={`p-4 rounded-2xl border border-line bg-surface-2 flex flex-col justify-between hover:border-accent/30 hover:bg-surface-2 transition duration-200 ${hasTrialHistory ? "opacity-60" : ""}`}
          >
            <div>
              <div className="flex items-center gap-1.5 text-xs text-accent font-bold uppercase tracking-wider">
                <Clock size={12} />
                <span>Trial</span>
              </div>
              <h3 className="text-lg font-bold text-content mt-1 leading-tight">14-Day Free Trial</h3>
              <p className="text-xs text-content-subtle mt-1.5 leading-relaxed line-clamp-2 min-h-[2rem]">
                Test-drive growth forecasting tools free for 14 days. Cancel anytime.
              </p>
              <div className="mt-2.5 flex items-baseline gap-1 text-content">
                <span className="text-2xl font-semibold">Free</span>
                <span className="text-xs text-content-muted">then ₹4,995/mo</span>
              </div>
              <ul className="mt-2.5 space-y-1.5 text-[11px] text-content-muted font-medium">
                <li className="flex items-center gap-1.5"><Check size={12} className="text-emerald-500" /> 10,000 SKUs</li>
                <li className="flex items-center gap-1.5"><Check size={12} className="text-emerald-500" /> 5 User Seats</li>
              </ul>
            </div>
            <Button
              className="w-full mt-4"
              variant={hasTrialHistory ? "secondary" : "primary"}
              disabled={hasTrialHistory}
              onClick={() => handleSelectPlan("growth_monthly")}
            >
              {hasTrialHistory ? "Trial Already Used" : "Start Free Trial"}
            </Button>
          </div>

          {/* Option 2: Growth Plan */}
          <div className="p-4 rounded-2xl border border-line bg-surface-2 flex flex-col justify-between hover:border-accent/30 hover:bg-surface-2 transition duration-200">
            <div>
              <div className="flex items-center gap-1.5 text-xs text-accent font-bold uppercase tracking-wider">
                <Sparkles size={12} />
                <span>Growth</span>
              </div>
              <h3 className="text-lg font-bold text-content mt-1 leading-tight">
                {billingCycle === "monthly" ? "Growth Monthly" : "Growth Yearly"}
              </h3>
              <p className="text-xs text-content-subtle mt-1.5 leading-relaxed line-clamp-2 min-h-[2rem]">
                Core predictive analytics. Starts with a 14-day free trial.
              </p>
              <div className="mt-2.5">
                <div className="flex items-baseline gap-1 text-content">
                  <span className="text-2xl font-semibold">
                    {billingCycle === "monthly" ? "₹4,995" : "₹49,950"}
                  </span>
                  <span className="text-xs text-content-muted">
                    {billingCycle === "monthly" ? "/month" : "/year"}
                  </span>
                </div>
                {billingCycle === "yearly" && (
                  <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold mt-1">
                    (₹4,162/mo value)
                  </div>
                )}
              </div>
              <ul className="mt-2.5 space-y-1.5 text-[11px] text-content-muted font-medium">
                <li className="flex items-center gap-1.5"><Check size={12} className="text-emerald-500" /> 10,000 SKUs</li>
                <li className="flex items-center gap-1.5"><Check size={12} className="text-emerald-500" /> 5 User Seats</li>
              </ul>
            </div>
            {hasTrialHistory ? (
              <a className="btn-secondary w-full mt-4 text-center" href={billingMailto("Switch on Growth")}>
                Ask our team
              </a>
            ) : (
              <Button
                className="w-full mt-4"
                variant="secondary"
                onClick={() => handleSelectPlan(billingCycle === "monthly" ? "growth_monthly" : "growth_yearly")}
              >
                Select Growth
              </Button>
            )}
          </div>

          {/* Option 3: Scale Plan */}
          <div className="p-4 rounded-2xl border-2 border-accent bg-accent/5 ring-4 ring-accent/5 flex flex-col justify-between hover:bg-accent/10 transition duration-200 relative">
            <span className="absolute -top-2.5 right-4 bg-accent text-accent-fg text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full shadow-sm">
              Popular
            </span>
            <div>
              <div className="flex items-center gap-1.5 text-xs text-accent font-bold uppercase tracking-wider">
                <Sparkles size={12} />
                <span>Scale</span>
              </div>
              <h3 className="text-lg font-bold text-content mt-1 leading-tight">
                {billingCycle === "monthly" ? "Scale Monthly" : "Scale Yearly"}
              </h3>
              <p className="text-xs text-content-subtle mt-1.5 leading-relaxed line-clamp-2 min-h-[2rem]">
                Advanced models for scaling operations. Starts with a 14-day free trial.
              </p>
              <div className="mt-2.5">
                <div className="flex items-baseline gap-1 text-content">
                  <span className="text-2xl font-semibold">
                    {billingCycle === "monthly" ? "₹14,995" : "₹149,950"}
                  </span>
                  <span className="text-xs text-content-muted">
                    {billingCycle === "monthly" ? "/month" : "/year"}
                  </span>
                </div>
                {billingCycle === "yearly" && (
                  <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold mt-1">
                    (₹12,495/mo value)
                  </div>
                )}
              </div>
              <ul className="mt-2.5 space-y-1.5 text-[11px] text-content-muted font-medium">
                <li className="flex items-center gap-1.5"><Check size={12} className="text-emerald-500" /> 100,000 SKUs</li>
                <li className="flex items-center gap-1.5"><Check size={12} className="text-emerald-500" /> 25 User Seats</li>
              </ul>
            </div>
            {hasTrialHistory ? (
              <a className="btn-secondary w-full mt-4 text-center" href={billingMailto("Switch on Scale")}>
                Ask our team
              </a>
            ) : (
              <Button
                className="w-full mt-4"
                variant="primary"
                onClick={() => handleSelectPlan(billingCycle === "monthly" ? "scale_monthly" : "scale_yearly")}
              >
                Select Scale
              </Button>
            )}
          </div>

          {/* Option 4: Enterprise */}
          <div className="p-4 rounded-2xl border border-line bg-surface-2 flex flex-col justify-between hover:border-accent/30 hover:bg-surface-2 transition duration-200">
            <div>
              <div className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400 font-bold uppercase tracking-wider">
                <Shield size={12} />
                <span>Enterprise</span>
              </div>
              <h3 className="text-lg font-bold text-content mt-1 leading-tight">Enterprise Custom</h3>
              <p className="text-xs text-content-subtle mt-1.5 leading-relaxed line-clamp-2 min-h-[2rem]">
                SLA guarantees, SSO, dedicated infrastructure, and GxP compliance.
              </p>
              <div className="mt-2.5 flex items-baseline gap-1 text-content">
                <span className="text-2xl font-semibold">Custom</span>
                <span className="text-xs text-content-muted">pricing</span>
              </div>
              <ul className="mt-2.5 space-y-1.5 text-[11px] text-content-muted font-medium">
                <li className="flex items-center gap-1.5"><Check size={12} className="text-emerald-500" /> Unlimited SKUs</li>
                <li className="flex items-center gap-1.5"><Check size={12} className="text-emerald-500" /> GxP Compliance</li>
              </ul>
            </div>
            <button
              type="button"
              onClick={() => setShowEnterpriseModal(true)}
              className="w-full mt-4 inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-surface border border-line-strong hover:bg-surface-2 text-content text-xs font-semibold transition-colors shadow-sm text-center cursor-pointer"
            >
              Contact Sales
            </button>
          </div>

        </div>

        {/* Footer/Logout button */}
        <div className="mt-4 pt-3 border-t border-line w-full flex items-center justify-between">
          <p className="text-[11px] text-content-subtle">
            Logged in as <span className="font-semibold text-content-muted">{userEmail}</span>. Not your account?
          </p>
          <button
            onClick={() => logout()}
            className="text-xs font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
          >
            Sign Out
          </button>
        </div>

      </div>

      {/* Confirmation Modal */}
      {selectedPlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-surface/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl surface-glass-strong p-6 animate-scale-in text-left">
            <h2 className="text-lg font-bold text-content font-heading">
              Start your free trial
            </h2>
            <form onSubmit={handleConfirmSubscription} className="mt-4 space-y-4">
              <p className="text-xs text-content-muted leading-relaxed">
                Confirm your billing email. Your 14-day free trial starts now, with no card needed.
              </p>
              <Input
                label="Billing Email"
                type="email"
                placeholder="you@company.com"
                value={billingEmail}
                onChange={(e) => setBillingEmail(e.target.value)}
                required
              />
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setSelectedPlan(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  loading={subscribe.isPending}
                >
                  Start free trial
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Enterprise Contact Modal */}
      {showEnterpriseModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-surface/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl surface-glass-strong p-6 animate-scale-in text-left">
            <h2 className="text-lg font-bold text-content font-heading flex items-center gap-2">
              <Shield className="text-emerald-500" size={20} />
              Contact Enterprise Sales
            </h2>
            <form onSubmit={handleEnterpriseSubmit} className="mt-4 space-y-4">
              <p className="text-xs text-content-muted leading-relaxed">
                Enter your company details below. Submitting will prepare an email draft to our Enterprise team.
              </p>
              
              <Input
                label="Full Name"
                type="text"
                placeholder="John Doe"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                required
              />

              <Input
                label="Company Name"
                type="text"
                placeholder="Acme Corp"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                required
              />

              <div className="flex flex-col gap-1">
                <label className="label">Expected SKUs</label>
                <select
                  value={companySize}
                  onChange={(e) => setCompanySize(e.target.value)}
                  required
                  className="w-full rounded-xl px-3.5 py-2.5 text-sm outline-none transition-all duration-150 border border-line bg-surface text-content focus:border-accent focus:ring-2 focus:ring-accent-ring"
                >
                  <option value="" disabled>Select expected SKUs...</option>
                  <option value="100k-500k">100,000 - 500,000 SKUs</option>
                  <option value="500k-1m">500,000 - 1,000,000 SKUs</option>
                  <option value="1m+">Over 1,000,000 SKUs</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="label">Message / Requirements</label>
                <textarea
                  placeholder="Tell us about your inventory and forecasting needs..."
                  value={contactMessage}
                  onChange={(e) => setContactMessage(e.target.value)}
                  className="w-full rounded-xl px-3.5 py-2.5 text-sm outline-none transition-all duration-150 border border-line bg-surface text-content focus:border-accent focus:ring-2 focus:ring-accent-ring min-h-[80px] resize-y"
                  required
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setShowEnterpriseModal(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                >
                  Contact Sales
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );

  const appShellRoot = document.getElementById("app-shell-root");
  return appShellRoot ? createPortal(overlayContent, appShellRoot) : overlayContent;
};

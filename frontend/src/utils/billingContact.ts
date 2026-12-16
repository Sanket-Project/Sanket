/** There is no payment provider: paid plans are switched on by the team. */
export const BILLING_CONTACT = "billing@sanket-supply.com";
export const PAID_PLANS_BY_TEAM = "Paid plans are switched on by our team for now.";
export const billingMailto = (subject: string) =>
  `mailto:${BILLING_CONTACT}?subject=${encodeURIComponent(subject)}`;

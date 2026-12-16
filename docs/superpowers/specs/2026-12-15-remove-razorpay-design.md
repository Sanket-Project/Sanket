# Remove Razorpay — design

Approved by the owner on 15 December 2026 ("Yes, go ahead").

## Intent

The owner is moving off Razorpay and may or may not adopt another payment
provider later. For now nothing in the product may depend on, configure or
mention Razorpay. The leaked Razorpay test key makes this more urgent.

## What changes for a customer

- Choosing Growth or Scale starts that plan's 14-day trial with no card.
- A workspace that has used its trial cannot start a paid plan by itself. The
  server answers 409 with "Paid plans are switched on by our team for now";
  the subscription screen shows that and the billing@sanket-supply.com address.
- When a trial ends, access stops (unchanged server-side entitlement).
- Enterprise is unchanged: it is a zero-cost, team-activated plan.
- The Billing page shows plan, status, renewal date and usage; it has no pay,
  upgrade or portal buttons. Cancelling still works.

## What is removed

- Server: the Razorpay client, the webhook endpoint, `/billing/config`,
  `/billing/subscription/verify`, `/billing/create-order`,
  `/billing/verify-payment` and `/billing/portal`; the three Razorpay settings
  and `razorpay_total_count`; the `razorpay` package; the plan-sync script.
- Database: migration 0049 drops `plans.razorpay_plan_id`,
  `subscriptions.razorpay_customer_id` and `subscriptions.razorpay_subscription_id`,
  rewrites `sanket_resolve_tenant` without its `subscription` kind and
  `sanket_platform_subscriptions()` without `razorpay_billed`. Its downgrade
  restores the columns, the unique index, the column grants and both functions.
- App: the checkout button, the Razorpay script loader, the return-from-checkout
  handling, the billing config query, Razorpay on the landing connector list.
- Config: `RAZORPAY_*` in every env file, `.env.example`, `docker-compose.yml`;
  the Razorpay rules in AGENTS.md and CLAUDE.md; living operational docs.

## What stays

- Plans, subscriptions, trials, entitlement, usage meters, cancelling.
- Old migrations and `backend/sql/*` (rewriting them breaks upgrades), dated
  audit reports and past specs/plans (they are records).
- The two Razorpay fingerprints in the published-secret refusal list: they are
  hashes, and they stop the leaked values being reused in another setting.
- `app_base_url` (report links use it); its property is renamed `app_origin`.

## Approaches considered

1. Delete only the Razorpay code. Rejected: priced plans could then never be
   started, so no new workspace could get in.
2. Keep the code behind a disabled flag. Rejected: the owner asked for nothing
   Razorpay to remain.
3. Delete it and make trials provider-free, with paid activation by the team
   (chosen). Smallest working product without a payment provider.

## Not doing

No new payment provider, no admin UI for activation (a database update until
the admin console exists), no commit or push.

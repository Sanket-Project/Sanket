from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import structlog
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.billing import Plan, Subscription, SubscriptionStatus
from app.models.tenant import Tenant
from app.realtime import RealtimeEvent, get_connection_manager

log = structlog.get_logger(__name__)


class ManualActivationRequiredError(ValueError):
    """A paid plan was requested after the workspace used its trial.

    There is no payment provider: paid plans are switched on by the team.
    The router answers 409 with this message.
    """

    MESSAGE = (
        "Paid plans are switched on by our team for now. "
        "Email billing@sanket-supply.com to continue."
    )

    def __init__(self) -> None:
        super().__init__(self.MESSAGE)


class PlanChangeNotSupportedError(ValueError):
    """Tenant already holds a live subscription on a different plan."""


class TrialAlreadyUsedError(ValueError):
    """Tenant has consumed its one trial."""


# Subscription statuses that occupy a tenant's single live-subscription slot.
# Mirrors the partial unique index in migration 0017 — keep the two in sync.
LIVE_STATUSES: tuple[SubscriptionStatus, ...] = (
    SubscriptionStatus.trialing,
    SubscriptionStatus.active,
    SubscriptionStatus.past_due,
)


class SubscriptionManager:
    def __init__(self) -> None:
        # Realtime events buffered until the caller confirms the commit.
        self._pending_events: list[RealtimeEvent] = []

    async def start_subscription(
        self,
        session: AsyncSession,
        *,
        tenant_id: uuid.UUID,
        plan_id: str,
        billing_email: str,
    ) -> Subscription:
        plan = await session.get(Plan, plan_id)
        if plan is None:
            raise ValueError(f"Plan '{plan_id}' not found")

        tenant = await session.get(Tenant, tenant_id)
        if tenant is None:
            raise ValueError(f"Tenant '{tenant_id}' not found")

        # ── Idempotency ──────────────────────────────────────────────────────
        # A tenant may hold exactly one live subscription. Without this, a
        # double-submit created two subscriptions, while `get_subscription`
        # (newest-first) only ever surfaced one of them. The partial unique
        # index added in 0017 enforces this under concurrency; this check is
        # what turns the race into a friendly response instead of a 500.
        existing = await self._live(session, tenant_id)
        if existing is not None:
            log.info(
                "billing.subscription.already_live",
                tenant=str(tenant_id),
                existing_plan=existing.plan_id,
                requested_plan=plan_id,
                status=existing.status.value,
            )
            if existing.plan_id != plan_id:
                # Switching plans is a different operation (proration, cancel
                # the old mandate) and is not implemented yet. Fail loudly
                # rather than silently stacking a second subscription — the UI
                # currently offers "Switch to this plan", which lands here.
                raise PlanChangeNotSupportedError(
                    f"Tenant already subscribed to '{existing.plan_id}'. "
                    "Changing plans is not supported yet — cancel the current "
                    "subscription first."
                )
            return existing

        # ── Trial eligibility ────────────────────────────────────────────────
        # Trial length comes from the plan, never from the caller. Previously
        # `trial_days` was a request-body field (le=60), and trial reuse was
        # blocked only in React — so a crafted request could mint unlimited
        # 60-day trials.
        trial_days = plan.trial_days if await self._trial_available(session, tenant_id) else 0

        # ── No payment provider ──────────────────────────────────────────────
        # A trial needs no payment. A priced plan without a trial would need
        # one, and there is none: the team switches paid plans on by hand.
        # Zero-cost plans (enterprise, custom-billed) are created `incomplete`
        # and stay without access until someone activates them deliberately.
        now = datetime.now(tz=UTC)
        if trial_days > 0:
            status = SubscriptionStatus.trialing
            period_end = now + timedelta(days=trial_days)
        elif plan.base_price_cents > 0:
            log.info("billing.subscription.needs_team", tenant=str(tenant_id), plan=plan_id)
            raise ManualActivationRequiredError()
        else:
            status = SubscriptionStatus.incomplete
            period_end = now + timedelta(days=365 if plan.billing_interval == "year" else 30)

        sub = Subscription(
            tenant_id=tenant_id,
            plan_id=plan_id,
            status=status,
            current_period_start=now,
            current_period_end=period_end,
        )

        session.add(sub)
        await session.flush()
        log.info("billing.subscription.created", tenant=str(tenant_id), plan=plan_id)
        self._queue_notify(tenant_id, sub)
        return sub

    async def cancel(
        self,
        session: AsyncSession,
        *,
        tenant_id: uuid.UUID,
        at_period_end: bool = True,
    ) -> Subscription:
        sub = await self._active(session, tenant_id)
        if sub is None:
            raise ValueError("No active subscription")

        sub.cancel_at_period_end = at_period_end
        if not at_period_end:
            sub.status = SubscriptionStatus.cancelled
            sub.cancelled_at = datetime.now(tz=UTC)
        self._queue_notify(tenant_id, sub)
        return sub

    async def _active(self, session: AsyncSession, tenant_id: uuid.UUID) -> Subscription | None:
        """Newest subscription that can still be cancelled.

        Broader than :meth:`_live` — includes ``paused``, which does not occupy
        the tenant's live slot but is still cancellable.
        """
        res = await session.execute(
            select(Subscription)
            .where(
                Subscription.tenant_id == tenant_id,
                Subscription.status.in_((*LIVE_STATUSES, SubscriptionStatus.paused)),
            )
            .order_by(Subscription.created_at.desc())
            .limit(1)
        )
        return res.scalar_one_or_none()

    async def _live(self, session: AsyncSession, tenant_id: uuid.UUID) -> Subscription | None:
        """The subscription currently occupying the tenant's one live slot."""
        res = await session.execute(
            select(Subscription)
            .where(
                Subscription.tenant_id == tenant_id,
                Subscription.status.in_(LIVE_STATUSES),
            )
            .order_by(Subscription.created_at.desc())
            .limit(1)
        )
        return res.scalar_one_or_none()

    @staticmethod
    async def _trial_available(session: AsyncSession, tenant_id: uuid.UUID) -> bool:
        """True if this tenant has never had a subscription.

        One trial per tenant, forever. Any prior subscription row — including
        one that was cancelled or expired — burns it. The React layer already
        greys out the trial card on `!!sub`; this is the half that a crafted
        request cannot skip.
        """
        prior = await session.scalar(
            select(Subscription.id).where(Subscription.tenant_id == tenant_id).limit(1)
        )
        return prior is None

    def _queue_notify(self, tenant_id: uuid.UUID, sub: Subscription) -> None:
        """Buffer a `subscription.updated` event until the transaction commits.

        These events used to be published inline, mid-transaction. If the
        commit then failed, every connected client had already been told the
        subscription was active — the UI unlocked against state that was rolled
        back. The payload is snapshotted here because the ORM object is not
        safe to read after the session closes.

        Callers must invoke :meth:`flush_notifications` after the session's
        ``async with`` block exits. Dropping a realtime event is survivable;
        emitting one for a change that never committed is not.
        """
        self._pending_events.append(
            RealtimeEvent(
                type="subscription.updated",
                tenant_id=tenant_id,
                data={
                    "subscription_id": str(sub.id),
                    "plan_id": sub.plan_id,
                    "status": sub.status.value,
                    "cancel_at_period_end": sub.cancel_at_period_end,
                    "period_end": sub.current_period_end.isoformat(),
                },
            )
        )

    async def flush_notifications(self) -> None:
        """Publish buffered events. Call only after a successful commit."""
        queued, self._pending_events = self._pending_events, []
        for item in queued:
            try:
                await get_connection_manager().publish(item)
            except Exception as exc:  # noqa: BLE001
                # A realtime delivery failure must never fail a request whose
                # billing state change has already been committed.
                log.warning("billing.notify.publish_failed", error=str(exc))

    def discard_notifications(self) -> None:
        """Drop buffered events. Call when the transaction did not commit."""
        self._pending_events = []

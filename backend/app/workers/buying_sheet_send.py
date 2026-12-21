"""One claimed daily buying-sheet email attempt per workspace and local date."""

import asyncio
import hashlib
import uuid
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

import structlog
from sqlalchemy import select

from app.models.tenant import Tenant
from app.routers.buying_sheet import current_sheet
from app.services.buying_sheet_send import SendSettings, merge_send, send_settings
from app.services.buying_sheet_xlsx import render_procurement_xlsx
from app.services.notifications.communications import deliver_email, load_member
from app.services.notifications.email import EmailConfig

log = structlog.get_logger(__name__)
XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


class SendForbiddenError(Exception):
    """The caller may not receive a test send."""


def _now():
    return datetime.now(UTC)


async def _admin(db, tenant_id, user_id):
    async with db.session(str(tenant_id)) as session:
        user = await load_member(session, tenant_id, user_id)
        if user.role not in {"owner", "admin"}:
            raise ValueError("Sending requires administrator permission")
        return user.email


async def _message(db, tenant_id, industry, today):
    sheet = await current_sheet(db, tenant_id, industry)
    if sheet.state != "ready":
        return f"Today's buying sheet is unavailable. {sheet.reason or sheet.state}", None
    attachment = await asyncio.to_thread(render_procurement_xlsx, sheet)
    return (
        f"Your buying sheet for {today} is attached. Review its Notes sheet before ordering.",
        attachment,
    )


async def _deliver(
    db, app_settings, tenant_id, user_id, key, recipient, industry, today, body, attachment
):
    return await deliver_email(
        db,
        tenant_id,
        user_id,
        key,
        recipient,
        f"SANKET buying sheet — {today}",
        body,
        confirm=True,
        config=EmailConfig.from_settings(app_settings),
        attachment=attachment,
        attachment_name=f"sanket_procurement_{industry}_{today}_45d.xlsx",
        attachment_mime=XLSX_MIME,
    )


async def send_test(db, app_settings, tenant_id, user_id, industry):
    try:
        recipient = await _admin(db, tenant_id, user_id)
    except ValueError as error:
        raise SendForbiddenError from error
    async with db.session(str(tenant_id)) as session:
        tenant = await session.get(Tenant, tenant_id)
        timezone = send_settings(tenant.settings)["timezone"]
    today = _now().astimezone(ZoneInfo(timezone)).date().isoformat()
    body, attachment = await _message(db, tenant_id, industry, today)
    return await _deliver(
        db,
        app_settings,
        tenant_id,
        user_id,
        f"buying-sheet-test:{uuid.uuid4()}",
        recipient,
        industry,
        today,
        body,
        attachment,
    )


async def _finish(db, tenant_id, today, status, all_sent=False):
    async with db.session(str(tenant_id)) as session:
        tenant = await session.scalar(
            select(Tenant).where(Tenant.id == tenant_id).with_for_update()
        )
        if tenant is not None and send_settings(tenant.settings)["last_attempt_on"] == today:
            updates = {"last_status": status}
            if all_sent:
                updates["last_sent_on"] = today
            merge_send(tenant, updates)


async def _send_tenant(db, app_settings, tenant_id):
    async with db.session(str(tenant_id)) as session:
        tenant = await session.scalar(
            select(Tenant).where(Tenant.id == tenant_id).with_for_update()
        )
        if tenant is None:
            return 0
        stored = send_settings(tenant.settings)
        config = SendSettings.model_validate(
            {key: stored[key] for key in SendSettings.model_fields}
        )
        if not config.enabled or not config.recipients:
            return 0
        local = _now().astimezone(ZoneInfo(config.timezone))
        today = local.date().isoformat()
        if local.hour < config.send_hour or stored["last_attempt_on"] == today:
            return 0
        merge_send(tenant, {"last_attempt_on": today, "last_status": "sending"})
        industry = str(tenant.industry)
    # The claim commits before any build or outward action.
    try:
        user_id = uuid.UUID(stored["configured_by"] or "")
        await _admin(db, tenant_id, user_id)
    except ValueError:
        await _finish(
            db,
            tenant_id,
            today,
            {
                "state": "unauthorized",
                "recipients": [],
                "detail": "The saving administrator is no longer an active owner or admin. Save settings as an active administrator.",
            },
        )
        return 0
    try:
        body, attachment = await _message(db, tenant_id, industry, today)
        outcomes = []
        for recipient in config.recipients:
            key = f"buying-sheet:{today}:{hashlib.sha256(recipient.encode()).hexdigest()[:16]}"
            try:
                result = await _deliver(
                    db,
                    app_settings,
                    tenant_id,
                    user_id,
                    key,
                    recipient,
                    industry,
                    today,
                    body,
                    attachment,
                )
                state = result["state"]
            except Exception:  # A recipient failure must not stop the remaining recipients.
                state = "failed"
            outcomes.append({"recipient": recipient, "state": state})
        sent = sum(item["state"] == "sent" for item in outcomes)
        all_sent = sent == len(outcomes)
        await _finish(
            db,
            tenant_id,
            today,
            {"state": "sent" if all_sent else "failed", "recipients": outcomes},
            all_sent,
        )
        return sent
    except Exception:
        await _finish(
            db,
            tenant_id,
            today,
            {
                "state": "failed",
                "recipients": [],
                "detail": "The buying sheet could not be prepared or its delivery recorded. No automatic retry.",
            },
        )
        raise


async def tick(db, app_settings):
    sent = 0
    for tenant_id in await db.worker_tenant_ids("buying_sheet"):
        try:
            sent += await _send_tenant(db, app_settings, tenant_id)
        except Exception:  # Keep other workspaces running; never log addresses or SMTP errors.
            log.error("buying_sheet.send.tenant_failed", tenant_id=str(tenant_id))
    return sent

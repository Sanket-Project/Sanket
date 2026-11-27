import hashlib
import json
import uuid
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, Mock

import pytest

from app.services.notifications import communications
from app.services.notifications.email import EmailConfig, send_email


@pytest.mark.parametrize(
    ("options", "name", "mime"),
    [
        ({}, "sanket-roi.pdf", "application/pdf"),
        (
            {
                "attachment_name": "buying.xlsx",
                "attachment_mime": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            },
            "buying.xlsx",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        ),
    ],
)
def test_attachment_metadata_and_bytes(monkeypatch, options, name, mime):
    smtp = MagicMock()
    smtp.__enter__.return_value = smtp
    smtp.send_message.return_value = {}
    monkeypatch.setattr("smtplib.SMTP", Mock(return_value=smtp))
    assert (
        send_email(
            EmailConfig(host="smtp.example.test", sender="sanket@example.test"),
            "buyer@example.test",
            "Review",
            "Facts",
            b"attachment bytes",
            **options,
        )
        == "sent"
    )
    (attachment,) = smtp.send_message.call_args.args[0].iter_attachments()
    assert attachment.get_filename() == name
    assert attachment.get_content_type() == mime
    assert attachment.get_payload(decode=True) == b"attachment bytes"


@pytest.mark.parametrize("custom", [False, True])
async def test_delivery_forwards_attachment_metadata(monkeypatch, custom):
    tid, uid = uuid.uuid4(), uuid.uuid4()
    member = SimpleNamespace(id=uid, tenant_id=tid, role="owner", is_active=True)
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=member),
        execute=AsyncMock(return_value=Mock(scalar_one_or_none=Mock(return_value="claimed"))),
    )

    @asynccontextmanager
    async def scoped(scope):
        assert scope == str(tid)
        yield session

    transport = Mock(return_value="sent")
    monkeypatch.setattr(communications, "send_email", transport)
    options = (
        {
            "attachment_name": "buying.xlsx",
            "attachment_mime": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }
        if custom
        else {}
    )
    result = await communications.deliver_email(
        SimpleNamespace(session=scoped),
        tid,
        uid,
        "attachment-test",
        "buyer@example.test",
        "Review",
        "Facts",
        confirm=True,
        config=EmailConfig(host="smtp.example.test", sender="sanket@example.test"),
        attachment=b"attachment bytes",
        **options,
    )
    assert result == {"state": "sent"}
    assert transport.call_args.args[4] == b"attachment bytes"
    assert transport.call_args.kwargs["attachment_name"] == options.get(
        "attachment_name", "sanket-roi.pdf"
    )
    assert transport.call_args.kwargs["attachment_mime"] == options.get(
        "attachment_mime", "application/pdf"
    )
    fields = [
        "buyer@example.test",
        "Review",
        "Facts",
        hashlib.sha256(b"attachment bytes").hexdigest(),
    ]
    if custom:
        fields.extend([options["attachment_name"], options["attachment_mime"]])
    expected_hash = hashlib.sha256(json.dumps(fields, ensure_ascii=False).encode()).hexdigest()
    assert session.execute.call_args_list[0].args[1]["digest"] == expected_hash

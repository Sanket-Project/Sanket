"""Path-id parsing for routes that take an id as a plain string."""

from __future__ import annotations

import uuid

from app.core.exceptions import NotFoundError


def parse_id_or_404(raw: str, resource: str) -> uuid.UUID:
    """A malformed id names nothing, so it is "not found" (404), not an unhandled 500."""
    try:
        return uuid.UUID(raw)
    except ValueError:
        raise NotFoundError(resource) from None

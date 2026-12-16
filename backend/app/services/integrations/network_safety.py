"""Public connector destinations, pinned after DNS to prevent rebinding.

This applies only to customer-supplied connector endpoints, never the platform's
own database. Private customer networks require an operator-controlled gateway.
"""

from __future__ import annotations

import asyncio
import ipaddress
import socket
import ssl


class UnsafeDestinationError(ValueError):
    """Do not include resolved addresses or credentials in the user-facing error."""


def _public_address(value: str) -> str:
    try:
        address = ipaddress.ip_address(value)
    except ValueError as exc:
        raise UnsafeDestinationError("Connector destination is not allowed") from exc
    mapped = getattr(address, "ipv4_mapped", None)
    if (
        not address.is_global
        or address.is_multicast
        or address.is_reserved
        or (mapped is not None and not mapped.is_global)
        or getattr(address, "sixtofour", None) is not None
        or getattr(address, "teredo", None) is not None
    ):
        raise UnsafeDestinationError("Connector destination is not allowed")
    return str(address)


async def resolve_connector_host(host: str, port: int) -> str:
    """Resolve once, reject mixed unsafe DNS answers, return a numeric IP.

    The caller must connect to the returned IP, not resolve the hostname again.
    Certificate checks and HTTP Host must continue to use the original hostname.
    """
    if not host or "%" in host:
        raise UnsafeDestinationError("Connector destination is not allowed")
    try:
        ipaddress.ip_address(host)
    except ValueError:
        try:
            answers = await asyncio.wait_for(
                asyncio.to_thread(socket.getaddrinfo, host, port, type=socket.SOCK_STREAM),
                timeout=5.0,
            )
        except (OSError, TimeoutError, UnicodeError) as exc:
            raise UnsafeDestinationError("Connector destination could not be resolved") from exc
        if not answers:
            raise UnsafeDestinationError("Connector destination could not be resolved")
        addresses = [_public_address(str(answer[4][0])) for answer in answers]
        return addresses[0]
    else:
        return _public_address(host)


class ConnectorTLSContext(ssl.SSLContext):
    """Verify the DNS identity even when a DB driver connects to its pinned IP.

    Both asyncpg and aiomysql use asyncio TLS, which calls wrap_bio. Forcing the
    original hostname here retains certificate validation and SNI without a
    second DNS lookup. No CA or hostname-verification bypass is permitted.
    """

    def __new__(cls, hostname: str):
        return super().__new__(cls, ssl.PROTOCOL_TLS_CLIENT)

    def __init__(self, hostname: str) -> None:
        self.hostname = hostname
        self.load_default_certs()
        self.minimum_version = ssl.TLSVersion.TLSv1_2

    def wrap_bio(self, incoming, outgoing, server_side=False, server_hostname=None, session=None):
        return super().wrap_bio(
            incoming,
            outgoing,
            server_side=server_side,
            server_hostname=self.hostname,
            session=session,
        )

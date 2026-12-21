"""The frontend nginx config, which every page passes through in production.

Two nginx rules bit this file (found 21 Dec 2026, before the first Oracle deploy):

* nginx has no backslash line continuation. A quoted value split over lines
  keeps its newlines, so the CSP went out as one ``\\`` header plus eleven
  malformed header lines. Caddy (Go's strict HTTP reader) refused those
  responses, so every HTML page answered 502 behind the Oracle edge.
* ``add_header`` inside a ``location`` replaces, not extends, the server's
  headers. The cached-asset block's Cache-Control silently dropped nosniff,
  HSTS and the CSP from every JS, CSS and SVG response.
"""

from __future__ import annotations

import re
from pathlib import Path

NGINX = Path(__file__).resolve().parents[2] / "frontend" / "nginx.conf"


def _conf() -> str:
    return NGINX.read_text(encoding="utf-8")


def _blocks(conf: str, keyword: str) -> list[str]:
    """The text of every ``keyword ... { ... }`` block, braces matched."""
    blocks = []
    for match in re.finditer(rf"^\s*{keyword}\b[^{{]*\{{", conf, flags=re.MULTILINE):
        depth, i = 1, match.end()
        while depth:
            depth += {"{": 1, "}": -1}.get(conf[i], 0)
            i += 1
        blocks.append(conf[match.start() : i])
    return blocks


def _add_header_values(conf: str) -> list[str]:
    return re.findall(r'add_header\s+\S+\s+"([^"]*)"', conf)


def test_every_header_value_is_one_line() -> None:
    values = _add_header_values(_conf())
    assert values, "no quoted add_header values found"
    broken = [v[:40] for v in values if "\n" in v or "\\" in v]
    assert broken == [], f"multi-line or backslash-continued header values: {broken}"


def test_the_csp_names_every_directive_it_needs() -> None:
    (csp,) = re.findall(r'add_header\s+Content-Security-Policy\s+"([^"]*)"', _conf())
    for directive in (
        "default-src 'self'",
        "object-src 'none'",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
    ):
        assert directive in csp


def test_no_location_drops_the_server_security_headers() -> None:
    offenders = [
        b.strip().splitlines()[0] for b in _blocks(_conf(), "location") if "add_header" in b
    ]
    assert offenders == [], (
        f"add_header inside these locations drops the server headers: {offenders}"
    )


def test_hashed_assets_are_immutable_and_the_runtime_config_is_not() -> None:
    conf = _conf()
    cache_map = _blocks(conf, "map")[0]
    assert re.search(r'/sanket-config\.js\s+"no-store"\s*;', cache_map), cache_map
    assert "^/assets/" in cache_map
    assert "{8,}" in cache_map
    assert '"public, max-age=31536000, immutable"' in cache_map
    server = _blocks(conf, "server")[0]
    assert re.search(r"add_header\s+Cache-Control\s+\$\w+\s*;", server)


def test_google_popup_keeps_opener():
    assert re.search(r'Cross-Origin-Opener-Policy\s+"same-origin-allow-popups" always;', _conf())


def test_fonts_load_under_self_only_policy():
    root = NGINX.parent
    html = (root / "index.html").read_text(encoding="utf8")
    assert "fonts.googleapis.com" not in html
    assert "fonts.gstatic.com" not in html
    assert "font-src 'self' data:;" in _conf()
    assert 'href="/fonts/dm.css"' in html
    fonts = root / "public/fonts"
    css = (fonts / "dm.css").read_text(encoding="utf8")
    for name in ("DM Sans", "DM Serif Display", "DM Mono"):
        assert name in css
    sources = re.findall(r"url\(([^)]+\.woff2)\)", css)
    assert len(sources) >= 4
    for filename in sources:
        assert (fonts / filename).read_bytes().startswith(b"wOF2")


def test_production_cache_and_proxy():
    conf=_conf()
    assert "ml-api" not in conf
    assert "proxy_read_timeout 125s;" in conf
    assert "$http_x_forwarded_proto" in conf
    assert "no-cache, must-revalidate" in conf
    assert "expires 1y" not in conf
    assert "no-store" in conf

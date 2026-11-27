"""Refuse a release whose Kubernetes Secrets cannot serve the pods it will start.

    kubectl create --dry-run=client -o json -f release.yaml > release.json
    python3 check_release_secrets.py --namespace NS --manifest release.json \
        [--manifest migration.json] [--require SECRET:KEY ...]

Every non-optional secretKeyRef, envFrom secretRef and secret volume in the
rendered manifests is required, so the list cannot drift from the pods. A key
must be present and non-blank and must not be a template placeholder;
database URLs must not use the seeded 'changeme' password; the scheduler login
must be the discovery-only role with a password of its own. A missing key
otherwise surfaces only after migrations, as pods stuck in
CreateContainerConfigError. Only secret and key names are ever printed.
"""

from __future__ import annotations

import argparse
import base64
import binascii
import json
import shutil
import subprocess
import sys
from collections.abc import Callable, Iterable
from pathlib import Path
from urllib.parse import urlsplit

PLACEHOLDER = "REPLACE_ME"
DEFAULT_PASSWORD = ":changeme@"
SCHEDULER = ("sanket-scheduler-db-url", "SCHEDULER_DATABASE_URL")
APP = ("sanket-db-url", "DATABASE_URL")


def load_manifests(paths: Iterable[Path]) -> list[dict]:
    """Objects from kubectl JSON output: one object, a List, or several in a row."""
    docs: list[dict] = []
    decoder = json.JSONDecoder()
    for path in paths:
        text, pos = Path(path).read_text(encoding="utf-8"), 0
        while (pos := _skip_space(text, pos)) < len(text):
            value, pos = decoder.raw_decode(text, pos)
            docs.extend(value.get("items", []) if value.get("kind") == "List" else [value])
    return docs


def _skip_space(text: str, pos: int) -> int:
    while pos < len(text) and text[pos].isspace():
        pos += 1
    return pos


def required_keys(docs: Iterable[dict]) -> dict[str, set[str]]:
    """{secret name: keys} the manifests need; an empty set means the secret itself."""
    need: dict[str, set[str]] = {}

    def walk(node: object, parent: str | None = None) -> None:
        if isinstance(node, list):
            for item in node:
                walk(item, parent)
            return
        if not isinstance(node, dict):
            return
        if parent == "secretKeyRef" and not node.get("optional"):
            need.setdefault(node["name"], set()).add(node["key"])
        elif parent == "secretRef" and not node.get("optional"):
            need.setdefault(node["name"], set())
        elif parent == "secret" and "secretName" in node and not node.get("optional"):
            need.setdefault(node["secretName"], set()).update(item["key"] for item in node.get("items", []))
        for key, value in node.items():
            walk(value, key)

    walk(list(docs))
    return need


def _decode(secret: dict, key: str) -> str | None:
    raw = (secret.get("data") or {}).get(key)
    if raw is None:
        return None
    try:
        return base64.b64decode(raw, validate=True).decode("utf-8")
    except (binascii.Error, UnicodeDecodeError):
        return ""


def problems(need: dict[str, set[str]], fetch: Callable[[str], dict | None]) -> list[str]:
    found: list[str] = []
    values: dict[tuple[str, str], str] = {}
    for name in sorted(need):
        secret = fetch(name)
        if secret is None:
            found.append(f"Secret {name} does not exist")
            continue
        for key in sorted(need[name]):
            value = _decode(secret, key)
            if not value or not value.strip():
                found.append(f"Secret {name}: {key} is missing or empty")
            elif PLACEHOLDER in value:
                found.append(f"Secret {name}: {key} is still a template placeholder")
            elif key.endswith("DATABASE_URL") and DEFAULT_PASSWORD in value:
                found.append(f"Secret {name}: {key} still uses the default 'changeme' password")
            else:
                values[(name, key)] = value
    if SCHEDULER in values:
        scheduler = urlsplit(values[SCHEDULER])
        if scheduler.username != "sanket_scheduler":
            found.append(f"Secret {SCHEDULER[0]}: {SCHEDULER[1]} must log in as sanket_scheduler")
        if APP in values and scheduler.password and scheduler.password == urlsplit(values[APP]).password:
            found.append(f"Secret {SCHEDULER[0]}: {SCHEDULER[1]} reuses the same password as {APP[1]}")
    return found


def kubectl_fetch(namespace: str) -> Callable[[str], dict | None]:
    kubectl = shutil.which("kubectl") or "kubectl"

    def fetch(name: str) -> dict | None:
        result = subprocess.run(  # noqa: S603 — installed kubectl, names come from rendered manifests
            [kubectl, "-n", namespace, "get", "secret", name, "-o", "json", "--ignore-not-found"],
            capture_output=True, text=True, check=True,
        )
        return json.loads(result.stdout) if result.stdout.strip() else None

    return fetch


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--namespace", required=True)
    parser.add_argument("--manifest", type=Path, action="append", required=True)
    parser.add_argument("--require", action="append", default=[], metavar="SECRET:KEY",
                        help="a key the application needs even though its pod reference is optional")
    args = parser.parse_args(argv)
    need = required_keys(load_manifests(args.manifest))
    for item in args.require:
        name, _, key = item.partition(":")
        if not name or not key:
            parser.error(f"--require expects SECRET:KEY, got {item!r}")
        need.setdefault(name, set()).add(key)
    found = problems(need, kubectl_fetch(args.namespace))
    for problem in found:
        print(f"::error::{problem}")
    if not found:
        print(f"Checked {sum(len(k) or 1 for k in need.values())} required secret keys in {len(need)} secrets.")
    return 1 if found else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))

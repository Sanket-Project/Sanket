"""Signed artifact inventory. Verify bytes before trusted pickle deserialization."""
from __future__ import annotations

import hashlib
import hmac
import json
from pathlib import Path


def _payload(manifest: dict) -> bytes:
    return json.dumps({k: v for k, v in manifest.items() if k != "signature"},
                      sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def write_manifest(directory: Path, metadata: dict, key: str | None) -> dict:
    manifest = {**metadata, "files": {
        p.name: hashlib.sha256(p.read_bytes()).hexdigest()
        for p in sorted(directory.glob("*.joblib"))}}
    # Unsigned candidates can be inspected offline but can never be served.
    manifest["signature"] = hmac.new(key.encode(), _payload(manifest), hashlib.sha256).hexdigest() if key else None
    (directory / "manifest.json").write_text(json.dumps(manifest, indent=2, allow_nan=False), encoding="utf-8")
    return manifest


def verified_artifact_bytes(directory: Path, name: str, expected_digest: str) -> bytes:
    if Path(name).name != name or not name.endswith(".joblib"):
        raise ValueError("Invalid artifact manifest filename")
    path = directory / name
    if not path.resolve().is_relative_to(directory.resolve()):
        raise ValueError("Artifact escaped its manifest directory")
    data = path.read_bytes()
    if not hmac.compare_digest(hashlib.sha256(data).hexdigest(), expected_digest):
        raise ValueError("Artifact digest mismatch")
    return data


def verify_manifest(directory: Path, key: str | None, tenant: str, industry: str, *,
                    required_entry: str = "ensemble.joblib") -> dict:
    if not key:
        raise ValueError("Artifact signing key is not configured")
    path = directory / "manifest.json"
    if not path.is_file():
        raise ValueError("Artifact manifest is missing")
    manifest = json.loads(path.read_text(encoding="utf-8"))
    signature = manifest.get("signature")
    expected = hmac.new(key.encode(), _payload(manifest), hashlib.sha256).hexdigest()
    if not isinstance(signature, str) or not hmac.compare_digest(signature, expected):
        raise ValueError("Artifact manifest signature is invalid")
    if manifest.get("tenant_id") != tenant or manifest.get("industry") != industry:
        raise ValueError("Artifact manifest tenant or industry mismatch")
    files = manifest.get("files", {})
    if not isinstance(files, dict) or required_entry not in files:
        raise ValueError("Artifact manifest inventory is invalid")
    if set(files) != {p.name for p in directory.glob("*.joblib")}:
        raise ValueError("Artifact manifest inventory mismatch")
    for name, digest in files.items():
        verified_artifact_bytes(directory, name, digest)
    return manifest

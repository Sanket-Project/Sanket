"""Versioned tenant hybrid artifacts behind the signed serving boundary."""
from __future__ import annotations

import re
from datetime import date
from importlib.util import find_spec
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import UUID, uuid4

import joblib

from sanket_ml.config import MLSettings
from sanket_ml.models.artifacts import verified_artifact_bytes, verify_manifest, write_manifest
from sanket_ml.training.release_evidence import checkpoint_revisions, release_evidence
from sanket_ml.training.tenant_pipeline import DEFAULT_MODELS, NATIVE, TenantHybrid

ENTRY = "tenant_hybrid.joblib"
KIND = "tenant_residual_cqr_v1"
INDUSTRIES = ("fashion", "electronics", "pharma", "agrocenter", "hardware")
VERSION_PATTERN = r"^[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9a-f]{32}$"


def _namespace(settings: MLSettings, tenant: UUID, industry: str) -> Path:
    if industry not in INDUSTRIES:
        raise ValueError("Industry is not supported for hybrid artifacts")
    namespace = settings.artifact_root.resolve() / str(tenant) / industry / "tenant-hybrid"
    if namespace.resolve() != namespace:
        raise ValueError("Hybrid artifact namespace cannot use redirected directories")
    return namespace


def publish_tenant_hybrid(settings: MLSettings, tenant: UUID, industry: str, artifact: TenantHybrid) -> Path:
    """Publish an immutable candidate. Only the scoped database pointer can activate it."""
    if not release_evidence(artifact)["promotable"]:
        raise ValueError("Hybrid artifact failed its held-out promotion gate")
    if settings.artifact_signing_key is None:
        raise ValueError("Configure ML_ARTIFACT_SIGNING_KEY before publishing")
    namespace = _namespace(settings, tenant, industry)
    namespace.mkdir(parents=True, exist_ok=True)
    version = namespace / f"{artifact.trained_through.isoformat()}-{uuid4().hex}"
    with TemporaryDirectory(dir=namespace) as temp:
        working = Path(temp) / "artifact"
        working.mkdir()
        joblib.dump(artifact, working / ENTRY, compress=3)
        write_manifest(working, {
            "tenant_id": str(tenant), "industry": industry, "kind": KIND, "state": "candidate",
            "version": version.name,
            "trained_through": artifact.trained_through.isoformat(), "horizon": artifact.horizon,
            "checkpoints": checkpoint_revisions(artifact),
        }, settings.artifact_signing_key.get_secret_value())
        working.rename(version)
    return version


def load_tenant_hybrid(settings: MLSettings, tenant: UUID, industry: str, origin: date, horizon: int,
                       *, version: str | None = None) -> TenantHybrid | None:
    if version is None:
        return None
    if not re.fullmatch(VERSION_PATTERN, version):
        raise ValueError("Invalid hybrid artifact version")
    location = _namespace(settings, tenant, industry) / version
    if location.is_symlink() or not location.is_dir():
        raise ValueError("Scoped hybrid artifact version is missing")
    key = settings.artifact_signing_key
    manifest = verify_manifest(location, key.get_secret_value() if key else None, str(tenant), industry,
                               required_entry=ENTRY)
    checkpoints = manifest.get("checkpoints", {})
    if (manifest.get("kind") != KIND or manifest.get("state") != "candidate" or manifest.get("version") != version
            or set(checkpoints) - set(DEFAULT_MODELS) or checkpoints.get(NATIVE) != settings.chronos_revision):
        raise ValueError("Hybrid artifact is incompatible with the release runtime")
    built = date.fromisoformat(manifest["trained_through"])
    if (built.isoformat() != version[:10] or built.weekday() != 0
            or not 0 < (origin - built).days <= settings.tenant_hybrid_max_age_days
            or not horizon <= manifest.get("horizon", 0) <= 26):
        raise ValueError("Hybrid artifact does not cover this forecast horizon or origin")
    if set(checkpoints) - {NATIVE} and (not settings.tenant_hybrid_timestral_enabled or not find_spec("timestral")):
        raise ValueError("Hybrid artifact requires an enabled Timestral runtime")

    artifact = joblib.load(BytesIO(verified_artifact_bytes(location, ENTRY, manifest["files"][ENTRY])))
    if (not isinstance(artifact, TenantHybrid) or artifact.horizon != manifest["horizon"]
            or artifact.trained_through != built or checkpoint_revisions(artifact) != checkpoints
            or set(artifact.models) != set(checkpoints) or set(artifact.routes.values()) - set(checkpoints)
            or not release_evidence(artifact)["promotable"]):
        raise ValueError("Hybrid artifact contains incompatible metadata")
    return artifact

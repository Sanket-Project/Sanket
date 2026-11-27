"""Render a release from the image receipts of a successful CI build."""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
IMAGES = ("backend", "ml-api", "frontend")
DIGEST = r"sha256:[a-f0-9]{64}"


def verified_images(receipts: Path, repository: str, commit: str) -> tuple[dict[str, str], bool]:
    if not re.fullmatch(r"[a-f0-9]{40}", commit):
        raise ValueError("Invalid build commit")
    owner = repository.split("/", 1)[0].lower()
    images = {}
    timestral_available = False
    for name in IMAGES:
        receipt = json.loads((receipts / f"receipt-{name}.json").read_text())
        expected = f"ghcr.io/{owner}/{name}"
        if (
            receipt.get("repository") != repository
            or receipt.get("commit") != commit
            or receipt.get("name") != name
            or not re.fullmatch(re.escape(expected) + "@" + DIGEST, receipt.get("image", ""))
        ):
            raise ValueError(f"Invalid image receipt for {name}")
        images[name] = receipt["image"]
        if name == "ml-api":
            timestral_available = receipt.get("timestral") is True
    return images, timestral_available


def patch(kind: str, name: str, operations: list[dict]) -> dict:
    return {"target": {"kind": kind, "name": name}, "patch": json.dumps(operations)}


def change(path: str, value: object) -> dict:
    return {"op": "add", "path": path, "value": value}


def deployment_env(name: str, container: str, env: dict[str, str]) -> dict:
    return {
        "target": {"kind": "Deployment", "name": name},
        "patch": json.dumps({
            "apiVersion": "apps/v1",
            "kind": "Deployment",
            "metadata": {"name": name},
            "spec": {"template": {"spec": {"containers": [{
                "name": container,
                "env": [{"name": key, "value": value} for key, value in env.items()],
            }]}}},
        }),
    }


def render(directory: Path, spec: dict, output: Path) -> None:
    directory.joinpath("kustomization.yaml").write_text(json.dumps({
        "apiVersion": "kustomize.config.k8s.io/v1beta1",
        "kind": "Kustomization",
        **spec,
    }), encoding="utf-8")
    result = subprocess.run(["kubectl", "kustomize", str(directory)], check=True, stdout=subprocess.PIPE)
    output.write_bytes(result.stdout)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--receipts", type=Path, required=True)
    parser.add_argument("--repository", required=True)
    parser.add_argument("--commit", required=True)
    parser.add_argument("--environment", choices=("staging", "production"), required=True)
    parser.add_argument("--job-id", required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--migration-output", type=Path, required=True)
    args = parser.parse_args()

    images, timestral_available = verified_images(args.receipts, args.repository, args.commit)
    host = os.environ.get("PUBLIC_HOST", "")
    storage_class = os.environ.get("ARTIFACT_STORAGE_CLASS", "")
    postgres_image = os.environ.get("POSTGRES_IMAGE", "")
    backup_destination = os.environ.get("BACKUP_DESTINATION", "")
    backup_endpoint = os.environ.get("BACKUP_ENDPOINT", "")
    monitoring_namespace = os.environ.get("MONITORING_NAMESPACE", "") or "monitoring"
    release_enabled = os.environ.get("MODEL_RELEASE_ENABLED") == "true"
    timestral_enabled = os.environ.get("TIMESTRAL_ENABLED") == "true"
    if timestral_enabled and not timestral_available:
        raise ValueError("Timestral was enabled but is missing from the scanned ML image")
    if not re.fullmatch(r"[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}", host) or host.endswith(".example"):
        raise ValueError("PUBLIC_HOST must be a configured DNS name")
    if not re.fullmatch(r"[a-z0-9](?:[-.a-z0-9]*[a-z0-9])?", storage_class):
        raise ValueError("ARTIFACT_STORAGE_CLASS must name a verified RWX class")
    if not re.fullmatch(r"[A-Za-z0-9./_:-]+@" + DIGEST, postgres_image):
        raise ValueError("POSTGRES_IMAGE must be a compatible pgvector image pinned by digest")
    if not re.fullmatch(r"s3://[a-z0-9][a-z0-9./_-]+", backup_destination):
        raise ValueError("BACKUP_DESTINATION must name the environment's configured object prefix")
    if backup_endpoint and not re.fullmatch(r"https://[A-Za-z0-9.-]+(?::[0-9]{1,5})?", backup_endpoint):
        raise ValueError("BACKUP_ENDPOINT must be an HTTPS object service endpoint")
    if not re.fullmatch(r"[a-z0-9](?:[-a-z0-9]{0,61}[a-z0-9])?", monitoring_namespace):
        raise ValueError("Invalid MONITORING_NAMESPACE")
    if not re.fullmatch(r"[0-9]+-[0-9]+", args.job_id):
        raise ValueError("Invalid migration Job suffix")

    firebase = {key: value for key, variable in (
        ("apiKey", "FIREBASE_WEB_API_KEY"),
        ("projectId", "FIREBASE_PROJECT_ID"),
        ("authDomain", "FIREBASE_AUTH_DOMAIN"),
        ("appId", "FIREBASE_APP_ID"),
    ) if (value := os.environ.get(variable))}
    if not {"apiKey", "projectId"} <= firebase.keys():
        raise ValueError("Firebase web API key and project ID are required for staging and production")
    runtime_config = "window.__SANKET_CONFIG__ = " + json.dumps({"firebase": firebase}) + ";"
    transforms = [
        {"name": f"ghcr.io/sanket-project/{name}", "newName": image.split("@", 1)[0],
         "digest": image.split("@", 1)[1]}
        for name, image in images.items()
    ]
    ml_env = {"ML_TENANT_HYBRID_TIMESTRAL_ENABLED": str(timestral_enabled).lower()}
    postgres_patches = [
        change("/spec/imageName", postgres_image),
        change("/spec/backup/barmanObjectStore/destinationPath", backup_destination),
    ]
    if backup_endpoint:
        postgres_patches.append(change("/spec/backup/barmanObjectStore/endpointURL", backup_endpoint))
    ns = "sanket" if args.environment == "production" else "sanket-staging"
    # Write a temporary Kustomize layer adjacent to the existing overlays, then
    # remove it. Input values travel through JSON, never into shell code.
    with TemporaryDirectory(prefix=".release-", dir=HERE) as tmp:
        layer = Path(tmp)
        render(layer, {
            "resources": [f"../overlays/{args.environment}"],
            "images": transforms,
            "patches": [
                patch("Ingress", "sanket", [
                    change("/spec/rules/0/host", host),
                    change("/spec/tls/0/hosts/0", host),
                ]),
                patch("ConfigMap", "sanket-web-config", [change("/data/sanket-config.js", runtime_config)]),
                patch("PersistentVolumeClaim", "ml-artifacts", [change("/spec/storageClassName", storage_class)]),
                patch("Cluster", "postgres", postgres_patches),
                patch("NetworkPolicy", "allow-prometheus-scrapes", [change(
                    "/spec/ingress/0/from/0/namespaceSelector/matchLabels/kubernetes.io~1metadata.name",
                    monitoring_namespace,
                )]),
                deployment_env("backend", "api", {"ALLOWED_ORIGINS": f"https://{host}"}),
                deployment_env("release-worker", "worker", ml_env),
                deployment_env("ml-api", "inference", {
                    **ml_env, "ML_TENANT_HYBRID_ENABLED": str(release_enabled).lower(),
                }),
            ],
        }, args.output)
        names = ("migrate-job.yaml", "migrate-network.yaml")
        for name in names:
            shutil.copyfile(HERE / "base" / name, layer / name)
        render(layer, {
            "namespace": ns,
            "resources": list(names),
            "images": transforms,
            "patches": [patch("Job", "sanket-migrate", [change("/metadata/name", f"sanket-migrate-{args.job_id}")])],
        }, args.migration_output)


if __name__ == "__main__":
    main()

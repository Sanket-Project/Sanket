"""arm64 images and the gated SSH deploy to the Oracle VM (plan Task 9)."""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
import textwrap
from pathlib import Path

import pytest
import yaml

REPO = Path(__file__).resolve().parents[3]
WORKFLOWS = REPO / ".github" / "workflows"
COMMIT = "0123456789abcdef0123456789abcdef01234567"
DIGEST = "sha256:" + "ab" * 32


def _text(name: str) -> str:
    return (WORKFLOWS / name).read_text(encoding="utf-8")


def _workflow(name: str) -> dict:
    return yaml.safe_load(_text(name))


def _triggers(workflow: dict) -> dict:
    # PyYAML reads the bare key `on` as the boolean True.
    return workflow.get("on", workflow.get(True))


def _steps(workflow: str, job: str) -> list[dict]:
    return _workflow(workflow)["jobs"][job]["steps"]


def _step(workflow: str, job: str, name: str) -> dict:
    return next(s for s in _steps(workflow, job) if s.get("name") == name)


# --- build-images.yml --------------------------------------------------------


def test_build_matrix_includes_arm64():
    build = _workflow("build-images.yml")["jobs"]["build"]
    assert build["runs-on"] == "${{ matrix.arch.runner }}"
    arches = {a["runner"]: a["platform"] for a in build["strategy"]["matrix"]["arch"]}
    assert arches == {"ubuntu-24.04": "linux/amd64", "ubuntu-24.04-arm": "linux/arm64"}
    names = {i["name"] for i in build["strategy"]["matrix"]["image"]}
    assert names == {"backend", "ml-api", "frontend"}
    docker_build = next(s for s in build["steps"] if s.get("id") == "build")
    assert docker_build["with"]["platforms"] == "${{ matrix.arch.platform }}"


def test_every_architecture_is_scanned_before_it_is_pushed():
    names = [s.get("name", s.get("uses", "")) for s in _steps("build-images.yml", "build")]
    gate = names.index("Trivy gate (block on fixable CRITICAL and HIGH)")
    push = names.index("Push the scanned image and record its digest")
    assert gate < push


def test_receipts_name_the_multi_arch_manifest():
    jobs = _workflow("build-images.yml")["jobs"]
    # Only the manifest job writes release receipts, so a deploy can never
    # pick up a single-architecture image.
    build_uploads = [s for s in jobs["build"]["steps"] if "upload-artifact" in s.get("uses", "")]
    assert all(not s["with"]["name"].startswith("release-image-") for s in build_uploads)
    manifest = jobs["manifest"]
    assert manifest["needs"] == "build"
    publish = next(
        s for s in manifest["steps"] if s.get("name", "").startswith("Publish the multi-arch")
    )
    assert "docker buildx imagetools create" in publish["run"]
    assert '"$repo@$amd64" "$repo@$arm64"' in publish["run"]
    # The manifest must hold one image per architecture; attestation entries
    # (platform unknown/unknown) are allowed beside them.
    assert (
        '[.manifests[] | select(.platform.os == "linux") | .platform.architecture] | sort == ["amd64", "arm64"]'
        in publish["run"]
    )
    upload = next(s for s in manifest["steps"] if "upload-artifact" in s.get("uses", ""))
    assert upload["with"]["name"] == "release-image-${{ matrix.name }}"


# --- deploy-oracle.yml -------------------------------------------------------


def test_deploy_is_manual_and_gated():
    workflow = _workflow("deploy-oracle.yml")
    assert set(_triggers(workflow)) == {"workflow_dispatch"}
    job = workflow["jobs"]["deploy"]
    assert job["environment"]["name"] == "production"
    assert workflow["concurrency"]["cancel-in-progress"] is False
    find = _step("deploy-oracle.yml", "deploy", "Find the build's commit")["run"]
    assert '.path == ".github/workflows/build-images.yml"' in find
    assert '.conclusion == "success"' in find
    assert '"required_reviewers"' in find


def test_deploys_the_files_of_the_build_commit():
    checkout = next(
        s
        for s in _steps("deploy-oracle.yml", "deploy")
        if s.get("uses", "").startswith("actions/checkout")
    )
    assert checkout["with"]["ref"] == "${{ steps.release.outputs.commit }}"
    assert checkout["with"]["persist-credentials"] is False


def test_ssh_pins_host_key():
    text = _text("deploy-oracle.yml")
    trust = _step("deploy-oracle.yml", "deploy", "Trust only the VM's pinned host key")
    assert trust["env"]["ORACLE_KNOWN_HOSTS"] == "${{ secrets.ORACLE_KNOWN_HOSTS }}"
    assert "printf '%s\\n' \"$ORACLE_KNOWN_HOSTS\" > ~/.ssh/known_hosts" in trust["run"]
    assert re.search(r"StrictHostKeyChecking[ =]yes", trust["run"])
    assert not re.search(r"StrictHostKeyChecking[ =](no|accept-new|off)", text)
    assert "ssh-keyscan" not in text
    # Every connection goes through the "oracle" host entry that pins the key.
    for step in _steps("deploy-oracle.yml", "deploy"):
        for line in step.get("run", "").splitlines():
            if re.match(r"\s*(ssh|rsync)\b", line):
                assert re.search(r"\b(ssh oracle|oracle:)", line), line


def test_ships_files_through_bootstrap_not_onto_the_live_tree():
    ship = _step("deploy-oracle.yml", "deploy", "Ship this commit's scripts and SQL")["run"]
    assert "rsync -aR --delete infra/oracle/ infra/grafana/ backend/sql/ oracle:sanket-release/" in ship
    assert "ssh oracle sudo bash sanket-release/infra/oracle/bootstrap.sh --update" in ship
    assert "/opt/sanket" not in ship
    deploy = _step(
        "deploy-oracle.yml",
        "deploy",
        "Deploy (snapshot, migrate, start, health-gate, roll back on failure)",
    )
    assert (
        deploy["run"]
        == 'ssh oracle sudo -u sanket -H /opt/sanket/bin/deploy.sh "$BACKEND" "$ML" "$FRONTEND" "$DEPLOY_SHA"'
    )


def test_the_key_is_removed_even_on_failure():
    forget = _step("deploy-oracle.yml", "deploy", "Forget the key")
    assert forget["if"] == "always()"
    assert "~/.ssh/oracle" in forget["run"]


@pytest.mark.parametrize("name", ["build-images.yml", "deploy-oracle.yml"])
def test_no_secret_echo(name):
    text = _text(name)
    assert not re.search(r"echo\s+[^\n]*\$\{\{\s*secrets\.", text)
    # Secrets reach scripts through env:, never spliced into the script text.
    for job in _workflow(name)["jobs"].values():
        for step in job["steps"]:
            assert "secrets." not in step.get("run", ""), step.get("name")


# --- the digest check, run for real --------------------------------------------


def _read_refs_script() -> str:
    run = _step("deploy-oracle.yml", "deploy", "Read the scanned digests")["run"]
    body = run.split("<<'PY'\n", 1)[1].rsplit("\nPY", 1)[0]
    return textwrap.dedent(body)


def _receipt(folder: Path, name: str, image: str, commit: str = COMMIT) -> None:
    receipt = {
        "repository": "acme/sanket",
        "commit": commit,
        "name": name,
        "image": image,
        "timestral": False,
    }
    (folder / f"receipt-{name}.json").write_text(json.dumps(receipt), encoding="utf-8")


def _run_read_refs(tmp_path: Path, images: dict[str, str], commit: str = COMMIT):
    (tmp_path / "infra" / "kubernetes").mkdir(parents=True)
    shutil.copy(
        REPO / "infra" / "kubernetes" / "render_release.py", tmp_path / "infra" / "kubernetes"
    )
    receipts = tmp_path / "release-receipts"
    receipts.mkdir()
    for name, image in images.items():
        _receipt(receipts, name, image, commit)
    output = tmp_path / "github_output"
    env = {"GITHUB_REPOSITORY": "acme/sanket", "DEPLOY_SHA": COMMIT, "GITHUB_OUTPUT": str(output)}
    import os

    result = subprocess.run(  # noqa: S603
        [sys.executable, "-c", _read_refs_script()],
        cwd=tmp_path,
        env={**os.environ, **env},
        capture_output=True,
        text=True,
    )
    return result, output


def _images(**override: str) -> dict[str, str]:
    images = {name: f"ghcr.io/acme/{name}@{DIGEST}" for name in ("backend", "ml-api", "frontend")}
    return {**images, **override}


def test_refs_are_digests(tmp_path):
    result, output = _run_read_refs(tmp_path, _images())
    assert result.returncode == 0, result.stderr
    assert output.read_text(encoding="utf-8").splitlines() == [
        f"backend=ghcr.io/acme/backend@{DIGEST}",
        f"ml=ghcr.io/acme/ml-api@{DIGEST}",
        f"frontend=ghcr.io/acme/frontend@{DIGEST}",
    ]


@pytest.mark.parametrize(
    "images",
    [
        _images(backend="ghcr.io/acme/backend:latest"),
        _images(frontend="ghcr.io/acme/frontend:sha-0123456"),
        _images(**{"ml-api": "ghcr.io/someone-else/ml-api@" + DIGEST}),
    ],
)
def test_refuses_anything_but_this_repos_digests(tmp_path, images):
    result, output = _run_read_refs(tmp_path, images)
    assert result.returncode != 0
    assert not output.exists()


def test_refuses_receipts_from_another_commit(tmp_path):
    result, output = _run_read_refs(tmp_path, _images(), commit="f" * 40)
    assert result.returncode != 0
    assert not output.exists()

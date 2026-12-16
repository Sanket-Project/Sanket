"""GitHub Actions workflows must not fail on pushes for reasons the repo does not control.

Found 16 Dec 2026: every push to main and every weekly schedule went red because
the Pages deploy ran on a repo without Pages, the GKE deploy ran with no
cluster configured, and the secret scan gave no detail about what it found.
Optional deploy targets are opt-in through repository variables.
"""

from __future__ import annotations

from pathlib import Path

import yaml

WORKFLOWS = Path(__file__).resolve().parents[2] / ".github" / "workflows"


def _workflow(name: str) -> dict:
    return yaml.safe_load((WORKFLOWS / name).read_text(encoding="utf-8"))


def _job_if(workflow: str, job: str) -> str:
    return " ".join(str(_workflow(workflow)["jobs"][job].get("if", "")).split())


def test_pages_deploy_is_opt_in():
    condition = _job_if("deploy-pages.yml", "deploy")
    assert "vars.PAGES_ENABLED == 'true'" in condition


def test_automatic_gke_deploy_is_opt_in():
    condition = _job_if("deploy.yml", "deploy")
    # A manual dispatch stays available; the automatic path after build-images
    # runs only when the repo says GKE is its target.
    assert "github.event_name == 'workflow_dispatch'" in condition
    assert "vars.DEPLOY_TARGET == 'gke'" in condition


def test_secret_scan_reports_redacted_findings():
    steps = _workflow("security.yml")["jobs"]["secret-scan"]["steps"]
    detect = next(step for step in steps if step.get("name") == "gitleaks detect")
    command = detect["run"]
    assert "--redact" in command
    assert "--verbose" in command

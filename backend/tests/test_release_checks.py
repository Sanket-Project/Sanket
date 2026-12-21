import runpy
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
CI = ROOT / ".github/workflows"


@pytest.mark.parametrize("name", ["deploy.yml", "deploy-oracle.yml", "build-images.yml"])
def test_checks_precede_release(name):
    workflow = yaml.safe_load((CI / name).read_text())
    jobs = workflow["jobs"]
    if "build" in jobs:
        assert jobs["build"]["needs"] == "checks"
    steps = jobs["checks" if "checks" in jobs else "deploy"]["steps"]
    commands = [step.get("run", "") for step in steps]
    gate = next(c for c in commands if "release_checks.py" in c)
    assert "GITHUB_SHA" in gate or "DEPLOY_SHA" in gate


@pytest.mark.parametrize("conclusion", [None, "failure", "cancelled", "skipped", "success"])
def test_gate_requires_current_success(conclusion):
    gate = runpy.run_path(str(ROOT / ".github/release_checks.py"))
    assert set(gate["WORKFLOWS"]) >= {"backend-ci", "frontend-ci", "ml-ci", "security"}
    passed = {"head_sha": "a" * 40, "conclusion": "success", "status": "completed", "id": 1}
    latest = {**passed, "id": 2, "conclusion": conclusion}
    assert gate["successful"]([passed, latest], "a" * 40) == (conclusion == "success")
    assert not gate["successful"]([], "a" * 40)
    assert not gate["successful"]([passed], "b" * 40)

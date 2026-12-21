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


def test_ml_ci_matches_cpu_wheel():
    import tomllib

    ml = ROOT / "backend/ml"
    packages = tomllib.loads((ml / "uv.lock").read_text())["package"]
    assert [p["version"] for p in packages if p["name"] == "torch"] == ["2.13.0"]
    workflow = (CI / "ml-ci.yml").read_text()
    assert "uv sync --frozen" in workflow
    assert "uv run --no-sync pytest" in workflow
    assert "torch==2.6" not in workflow
    recipe = (ml / "Dockerfile").read_text()
    assert "torch-2.13.0" in workflow
    assert recipe.split("amd64) cpu_arch=x86_64; cpu_hash=")[1].split()[0] in workflow


def test_all_actions_and_permissions_are_explicit():
    import re

    for path in CI.glob("*.yml"):
        workflow = yaml.safe_load(path.read_text())
        assert workflow["permissions"]["contents"] == "read", path
        assert "packages" not in workflow["permissions"]
        assert "security-events" not in workflow["permissions"]
        for job in workflow["jobs"].values():
            for step in job.get("steps", []):
                if "uses" in step:
                    assert re.fullmatch(r"[^@]+@[0-9a-f]{40}", step["uses"]), path
    updates = yaml.safe_load((ROOT / ".github/dependabot.yml").read_text())["updates"]
    assert {"github-actions", "npm", "uv", "pip"} <= {u["package-ecosystem"] for u in updates}

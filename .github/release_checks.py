"""Require successful push workflows for the exact release commit."""

import argparse
import json
import os
import re
import subprocess
import time

WORKFLOWS = ("backend-ci", "frontend-ci", "ml-ci", "security")


def successful(runs, commit):
    matching = [r for r in runs if r["head_sha"] == commit]
    if not matching:
        return False
    latest = max(matching, key=lambda r: r["id"])
    return latest["status"] == "completed" and latest["conclusion"] == "success"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("commit")
    parser.add_argument("--wait", action="store_true")
    args = parser.parse_args()
    if not re.fullmatch("[0-9a-f]{40}", args.commit):
        parser.error("Expected a full commit SHA")
    repo = os.environ["GITHUB_REPOSITORY"]
    deadline = time.monotonic() + (2700 if args.wait else 0)
    while True:
        blocked = []
        for name in WORKFLOWS:
            url = (
                f"repos/{repo}/actions/workflows/{name}.yml/runs"
                f"?event=push&head_sha={args.commit}&per_page=100"
            )
            data = json.loads(subprocess.check_output(["gh", "api", url], timeout=30))
            runs = [r for r in data["workflow_runs"] if r["head_repository"]["full_name"] == repo]
            if not successful(runs, args.commit):
                blocked.append(name)
                if runs and max(runs, key=lambda r: r["id"])["status"] == "completed":
                    raise SystemExit(f"{name} did not succeed for {args.commit}")
        if not blocked:
            print(f"All release checks passed for {args.commit}")
            return
        if time.monotonic() >= deadline:
            raise SystemExit(f"Missing or incomplete release checks for {args.commit}: {blocked}")
        time.sleep(30)


if __name__ == "__main__":
    main()

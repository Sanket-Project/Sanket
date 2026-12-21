"""Repository metadata checks; no secret values are read or printed."""
import shutil
import subprocess
from pathlib import Path


def test_operator_environment_backups_are_not_tracked():
    root = Path(__file__).resolve().parents[2]
    tracked = subprocess.run(  # noqa: S603 - fixed git arguments, no shell
        [shutil.which("git"), "ls-files", "backups"], cwd=root, capture_output=True, text=True, check=True,
    ).stdout.splitlines()
    assert not [p for p in tracked if ".env" in Path(p).name], "Operator environment backups must not be tracked"


def test_new_environment_backups_are_ignored():
    root = Path(__file__).resolve().parents[2]
    check = subprocess.run(  # noqa: S603 - fixed git arguments, no shell
        [shutil.which("git"), "check-ignore", "--no-index", "backups/backend.env.future-backup"],
        cwd=root, capture_output=True, text=True,
    )
    assert check.returncode == 0

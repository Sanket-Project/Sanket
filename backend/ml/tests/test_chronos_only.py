import pytest
from pydantic import ValidationError

from benchmarks.harness.models import build
from sanket_ml.config import MLSettings
from sanket_ml.registry import list_all


def test_only_chronos_is_registered():
    assert list_all() == ["chronos"]


@pytest.mark.parametrize("repo", ["amazon/chronos-t5-small", "amazon/chronos-bolt-small"])
def test_explicit_revision_cannot_enable_a_legacy_checkpoint(repo):
    with pytest.raises(ValidationError, match="amazon/chronos-2"):
        MLSettings(chronos_repo=repo, chronos_revision="1" * 40)


@pytest.mark.parametrize("name", ["chronos_bolt_small", "t0_gamma", "tirex2_fevbench", "zoo:nhits"])
def test_retired_adapters_are_rejected(name):
    with pytest.raises(ValueError, match="unknown model"):
        build([name], MLSettings())

"""Pinned Timestral checkpoints shared by offline benchmarking and tenant forecasts."""
from __future__ import annotations

from collections import defaultdict
from functools import lru_cache
from itertools import batched

import numpy as np

TIMESTRAL_CHECKPOINTS = {
    "timestral28": ("mistralai/Timestral-28M", "49b26409ac87b5935539a5d8ffe7f397b720db47"),
    "timestral209": ("mistralai/Timestral-209M", "9874d252ab0aae16f7f7c999f98f98d6ad7d8365"),
}


@lru_cache(maxsize=2)
def _load_checkpoint(name: str):
    try:
        from timestral import TimestralForecaster
    except ModuleNotFoundError as exc:
        if exc.name != "timestral":
            raise
        raise RuntimeError("Install benchmarks/requirements-timestral.txt in the ML environment") from exc
    repo, revision = TIMESTRAL_CHECKPOINTS[name]
    return TimestralForecaster.from_pretrained(repo, revision=revision, device="cpu")


def predict_timestral(name: str, contexts: dict[str, np.ndarray], horizon: int, batch_size: int,
                      known: dict[str, np.ndarray] | None = None) -> tuple[np.ndarray, ...]:
    """Return P10/P50/P90 in input order using batches of equal-length contexts."""
    groups = defaultdict(list)
    for idx, (uid, history) in enumerate(contexts.items()):
        groups[len(history)].append((idx, uid, history))
    output = np.empty((3, len(contexts), horizon), dtype=np.float32)
    model = _load_checkpoint(name)
    for same_length in groups.values():
        for batch in batched(same_length, max(1, min(batch_size, 32))):
            context = np.stack([history for _, _, history in batch])
            kwargs = {"known_covariates": np.stack([known[uid] for _, uid, _ in batch])} if known is not None else {}
            forecast = model.forecast(context, prediction_length=horizon, **kwargs)
            for i, level in enumerate((.1, .5, .9)):
                output[i, [idx for idx, _, _ in batch], :] = forecast.quantile(level).numpy()[:, 0, :]
    return tuple(output)

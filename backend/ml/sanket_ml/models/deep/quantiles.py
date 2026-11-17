"""Exact output contract for supported neuralforecast interval heads."""
import numpy as np
import pandas as pd


def interval_quantiles(frame: pd.DataFrame, prefix: str) -> tuple[np.ndarray, ...]:
    arrays = []
    for suffixes in [("-lo-80.0", "-lo-80"), ("-median",), ("-hi-80.0", "-hi-80")]:
        matches = [prefix + suffix for suffix in suffixes if prefix + suffix in frame.columns]
        if len(matches) != 1:
            raise ValueError(f"Missing or ambiguous {prefix} quantile columns")
        arrays.append(np.clip(frame[matches[0]].to_numpy(dtype="float32"), 0., None))
    # Each quantile is its own output head, so they can cross on a given row.
    # Sorting per row is the standard monotone rearrangement and never worsens
    # pinball loss; an unordered forecast is rejected by ForecastQuantiles.validate.
    return tuple(np.sort(np.stack(arrays), axis=0))

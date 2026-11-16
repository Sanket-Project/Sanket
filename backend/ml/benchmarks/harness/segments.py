"""Per-SKU segment labels, computed from training history only."""
from __future__ import annotations

import numpy as np
import pandas as pd

ADI_CUT = 1.32
CV2_CUT = 0.49
VELOCITY_WEEKS = 26


def _sb_class(y: np.ndarray) -> str:
    """Syntetos-Boylan demand class from average demand interval and CV²."""
    nonzero = y[y > 0]
    if len(nonzero) == 0:
        return "no_demand"
    adi = len(y) / len(nonzero)
    cv2 = float((nonzero.std() / nonzero.mean()) ** 2)
    if adi < ADI_CUT:
        return "smooth" if cv2 < CV2_CUT else "erratic"
    return "intermittent" if cv2 < CV2_CUT else "lumpy"


def _history(n: int) -> str:
    return "<26w" if n < 26 else "26-104w" if n < 104 else "104w+"


def classify(train: pd.DataFrame) -> pd.DataFrame:
    """Labels per ``unique_id``: ``velocity``, ``sb_class``, ``history``."""
    records = []
    for uid, group in train.sort_values("ds").groupby("unique_id", sort=True):
        y = group["y"].to_numpy(dtype=float)
        records.append({"unique_id": str(uid), "sb_class": _sb_class(y), "history": _history(len(y)),
                        "_recent": float(y[-VELOCITY_WEEKS:].mean()) if len(y) else 0.0})
    out = pd.DataFrame(records, columns=["unique_id", "sb_class", "history", "_recent"])
    if len(out) < 3:
        out["velocity"] = "medium"
    else:
        order = out.sort_values(["_recent", "unique_id"], ascending=[False, True]).index
        rank = pd.Series(np.arange(1, len(out) + 1), index=order)
        out["velocity"] = pd.qcut(rank, 3, labels=["fast", "medium", "slow"]).astype(str)
    return out.drop(columns="_recent").set_index("unique_id")[["velocity", "sb_class", "history"]]

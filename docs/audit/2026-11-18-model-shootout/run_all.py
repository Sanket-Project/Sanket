"""Reproduce every shootout run: one process per model and dataset, run one after another.

From backend/ml (PowerShell or bash), with the pinned weights cached:
    ../../backend/ml/.venv/Scripts/python.exe -X utf8 ../../docs/audit/2026-11-18-model-shootout/run_all.py validation
    ... run_all.py test

Each run calls the frozen harness (``benchmarks.harness.run``) with ``ma13`` as a naive
reference and one model, then appends the process's peak working set to ``memory.json``.
A separate process per model keeps load-time memory apart and stops paging from
skewing the timed inference. All neural models share min_history=8, so they score
the same SKU-weeks; ``summarise.py`` checks that before comparing them.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
MODELS = ["chronos2_cross", "chronos2", "timestral_209m", "timestral_28m", "patchtst_fm_r2", "simons_297m"]
DATASETS = {
    "swecha-demo": [],
    "sample-ethnicwear": ["--horizon", "4", "--step", "2", "--min-train", "8", "--n-test", "2"],
    "m5-weekly": ["--max-validation-origins", "3"],
    "synthetic-verticals": [],
}
ENV = {"HF_HUB_OFFLINE": "1", "ML_DEVICE": "cpu", "ML_TORCH_NUM_THREADS": "4",
       "OMP_NUM_THREADS": "2", "MKL_NUM_THREADS": "2", "PYTHONUNBUFFERED": "1"}
WRAPPER = (
    "import sys, psutil, runpy; sys.argv = ['benchmarks.harness.run'] + sys.argv[1:]\n"
    "try:\n    runpy.run_module('benchmarks.harness.run', run_name='__main__')\n"
    "finally:\n    print('PEAK_WSET_BYTES', psutil.Process().memory_info().peak_wset, flush=True)\n"
)


def main(split: str) -> None:
    memory_path = HERE / split / "memory.json"
    memory = json.loads(memory_path.read_text()) if memory_path.exists() else {}
    for dataset, extra in DATASETS.items():
        for model in MODELS:
            key = f"{dataset}/{model}"
            out = HERE / split / dataset / model
            if (out / "results.json").exists() and key in memory:
                continue
            started = time.time()
            # Fixed argv: this interpreter, the wrapper above and names from MODELS/DATASETS.
            proc = subprocess.run(  # noqa: S603
                [sys.executable, "-X", "utf8", "-c", WRAPPER, "--dataset", dataset, "--split", split,
                 "--models", f"ma13,{model}", "--out", str(out), "--save-rows", *extra],
                env={**os.environ, **ENV}, capture_output=True, text=True, check=False)
            peak = next((int(line.split()[1]) for line in proc.stdout.splitlines()
                         if line.startswith("PEAK_WSET_BYTES")), None)
            memory[key] = {"peak_wset_bytes": peak, "wall_seconds": round(time.time() - started, 1),
                           "returncode": proc.returncode}
            memory_path.parent.mkdir(parents=True, exist_ok=True)
            memory_path.write_text(json.dumps(memory, indent=2) + "\n")
            tail = [line for line in proc.stdout.splitlines() if model in line or "Error" in line][-2:]
            print(f"{key}: rc={proc.returncode} {memory[key]['wall_seconds']}s peak={peak} {tail}"
                  f"{proc.stderr[-400:] if proc.returncode else ''}", flush=True)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "validation")

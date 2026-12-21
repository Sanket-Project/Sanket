# SANKET model and code upgrade

Branch `upgrade/2026-11-18-models`, based on `audit/2026-11-16-fable`.
This records the validation checkpoint and the independently verified fixes.

**Recommendation. Keep Chronos-2 with cross-learning.** TiRex-2 won on
quantile loss in two datasets but missed the WAPE and runtime limits.
t0-gamma missed the quantile loss, WAPE and coverage rules. The numbers
below are validation results. The held-out split is reserved for a final
candidate after approval.

## Changes

| Area | Before | After |
|---|---|---|
| Forecast model under evaluation | Chronos-2 cross-learning, pinned | Same reference model. Added pinned t0-gamma and TiRex-2-fevbench CPU adapters and an optional two-model quantile median. |
| Offline Chronos | Separate unbatched, sampled-only loader | Uses the shared pinned loader and bounded inference. Native quantiles work with Chronos-2. |
| Croston/SBA | Started a process pool by default and could hang after a worker failed | Runs serially by default. Explicit worker settings remain supported. |
| Anomaly detector on NumPy 2 | `scores.ptp()` threw and led to a z-score fallback even when dependencies were installed | `np.ptp(scores)` passes the 120-week regression using real STL and Isolation Forest. |
| Anomaly detector in the local backend | Launcher could not import the detector from source, and backend runtime dependencies were missing | Launcher imports the detector. The pinned backend environment passes the 120-week Isolation Forest regression. |
| Unused code and packages | Prior static review and npm audit | Rechecked entry points and prepared recommendations. `sql_replay.py` still supports migration replay. |

[Candidate licences and validation rule](candidates.md) · [Unused-code recommendations](unused-code.md) · [Dependency, anomaly and local cleanup decisions](operations.md)

## Forecast validation

Validation runs use the existing origins and dataset hashes, shared eligible
SKU-weeks, and four PyTorch CPU threads. WAPE, band coverage and bias are
percentages. Quantile loss is the sum of P10, P50 and P90 pinball loss from
`results.json`. Elapsed seconds are measured per adapter by the harness.
Both new candidates used independent SKU histories. Chronos-2 used the
existing cross-learning adapter.

| Dataset | Model | WAPE | Quantile loss | P10–P90 coverage | Bias | Elapsed seconds |
|---|---|---:|---:|---:|---:|---:|
| [swecha-demo](phase1/swecha-comparison/scorecard.md) | Chronos-2 cross-learning | 20.35 | 7.16 | 82.26 | +0.80 | 3.6 |
| swecha-demo | t0-gamma | 22.75 | 8.09 | 80.85 | +0.59 | 3.8 |
| swecha-demo | TiRex-2-fevbench | 23.97 | 8.39 | 78.50 | −2.78 | 15.1 |
| [sample-ethnicwear](phase1/ethnicwear-comparison/scorecard.md) | Chronos-2 cross-learning | 14.23 | 1.09 | 92.37 | −1.17 | 9.3 |
| sample-ethnicwear | t0-gamma | 14.70 | 1.13 | 91.48 | −1.54 | 13.9 |
| sample-ethnicwear | TiRex-2-fevbench | 14.06 | 1.04 | 81.61 | −0.77 | 85.7 |
| [m5-weekly](phase1/m5-comparison/scorecard.md) | Chronos-2 cross-learning | 53.47 | 4.27 | 74.21 | −9.15 | 144.7 |
| m5-weekly | t0-gamma | 53.25 | 4.29 | 79.89 | −13.82 | 209.9 |
| m5-weekly | TiRex-2-fevbench | 52.88 | 4.22 | 80.60 | −13.14 | 518.5 |

Each model forecast every eligible SKU-week in the paired runs, giving
2,340 on swecha-demo, 3,840 on sample-ethnicwear and 77,714 on M5.

- **t0-gamma** had higher quantile loss in all three datasets, raised swecha-demo
  WAPE by 2.39 points, and exceeded the 90% coverage ceiling on sample-ethnicwear.
- **TiRex-2-fevbench** improved quantile loss and WAPE on both sample-ethnicwear
  and M5. It raised swecha-demo WAPE by 3.62 points and took 4.19×, 9.22× and
  3.58× the incumbent's elapsed time on the respective datasets.
- **Two-model median** is available via `median:<first>+<second>` and passed
  adapter tests. It was omitted from this benchmark. The leading challenger
  TiRex-2 alone exceeded the 2× CPU budget on each dataset and the median
  would also have to run its other member.

The first TiRex-2 run stopped because its residual blocks compile on
first call. The eager CPU adapter then passed an offline, real-weight
smoke and both fashion validations. [Initial compiler error](phase1/swecha-candidates/scorecard.md)

The current comparison uses the incumbent's full eligible M5 set. The
prior 53.24% WAPE used the 73,827 SKU-weeks shared with other baselines.
On all 77,714 eligible SKU-weeks, the prior Chronos-2 run and this run
both show 53.47% WAPE. [Prior run data](../2026-11-16-fable/phase3/m5-validation-models/results.json) · [Current standalone reference](phase1/m5-reference/results.json)

From `backend/ml` in PowerShell, with the pinned snapshots cached:

```powershell
$env:HF_HUB_OFFLINE = "1"
$env:ML_DEVICE = "cpu"
$env:ML_TORCH_NUM_THREADS = "4"
$env:OMP_NUM_THREADS = "2"
$env:MKL_NUM_THREADS = "2"
$models = "chronos2_cross,t0_gamma,tirex2_fevbench"
$out = "../../docs/audit/2026-11-18-model-upgrade/phase1"
& .venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset swecha-demo --split validation --models $models --out "$out/swecha-comparison"
& .venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset sample-ethnicwear --split validation --horizon 4 --step 2 --min-train 8 --n-test 2 --models $models --out "$out/ethnicwear-comparison"
& .venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset m5-weekly --split validation --max-validation-origins 3 --models $models --out "$out/m5-comparison"
```

## Offline zoo

The frozen swecha-demo validation harness ran two origins with both repaired
wrappers. They finished on the same 936 SKU-weeks. Croston/SBA measured
27.61% WAPE and 71.90% P10–P90 coverage. The Chronos zoo wrapper measured
17.40% WAPE and 83.44% coverage. The latter uses a different origin subset
from the main serving-candidate validation. [Repaired wrappers scorecard](phase2/swecha-repaired-wrappers/scorecard.md)

ETS (23.4% WAPE), seasonal naive (25.2%) and LightGBM (25.9%) also ran.
N-HiTS and TFT failed the minimum training-history check. The legacy
TimesFM, Moirai and Lag-Llama packages were unavailable. DeepAR was omitted
from this rerun due to the previous CPU timeout. ADIDA and the stacked
ensemble were outside this registry run. [Zoo scorecard](phase2/swecha-zoo/scorecard.md)

## Verification

| Command | Result |
|---|---|
| `npm.cmd run typecheck` from frontend | Passed |
| `npm.cmd run lint` from frontend | 0 errors, 5 warnings |
| `npm.cmd test` from frontend | 896 passed across 149 files |
| `UV_OFFLINE=1 uv run --no-sync pytest` from backend, with Docker Desktop running | Baseline yielded 1,605 passed and one Hypothesis timing health check in `test_allocation.py::test_never_exceeds_supply_or_need`. |
| `uv run --no-sync pytest tests/test_allocation.py -q --hypothesis-seed=334874157884910401044926203337333480943` from backend | All 9 passed in isolation with the original failure's seed. |
| `uv run --no-sync pytest tests/test_dev_stack.py -q` from backend | All 10 passed after the local import fix. |
| `PYTHONPATH=ml .venv/Scripts/python.exe -m pytest ml/tests/test_anomaly_detector.py -q` from backend | Passed using the installed backend versions of NumPy, scikit-learn and statsmodels. |
| `PYTHONPATH=ml uv run --no-sync pytest tests/test_dev_stack.py tests/test_allocation.py ml/tests/test_anomaly_detector.py -q --hypothesis-seed=334874157884910401044926203337333480943` from backend | 20 passed in the final environment. |
| `HF_HUB_OFFLINE=1 .venv/Scripts/python.exe -m pytest tests -q` from backend/ml | 195 passed, 10 warnings. |
| `uv lock --project backend --check --offline` | Validated dependency lock, including with the existing working-tree changes. |
| `uv sync --check --offline --locked --inexact --no-install-project` from backend | No runtime dependency changes needed after installation. |
| Ruff on changed ML source and tests, and path-scoped `git diff --check` | Passed. |

## Commits

| Commit | Change |
|---|---|
| `ff2dd45` | NumPy anomaly score regression and fix |
| `7baa405` | Chronos and Croston zoo inference repairs |
| `46ae93f` | Local backend import path for the anomaly detector |
| `60873db` | Pinned candidate adapters, benchmark-only dependencies and provenance |
| `0170659` | Backend anomaly dependency lock |

The user's staged backup deletion and existing working-tree dependency edits
were preserved. This implementation made no file deletions.

## Open decisions

- Choose how to present the short-history anomaly method. The current default
  requests 90 days, which cannot provide 104 observed weekly buckets.
- Decide whether to keep the trained route and fund tenant-specific promotion
  or retire it after checking callers.
- Review the unused-code recommendations, including whether to publish a
  landing page in this SPA, before wiring or deleting any items.
- Approve later candidate batches, the serving dependency split, the frontend
  package upgrades, and housekeeping deletions before proceeding.
- The validation checkpoint used the two approved candidates. Comparing more
  public models still requires the licence and download decisions in
  [the candidate audit](candidates.md).

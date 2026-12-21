# Dependency, anomaly and local cleanup decisions

## Backend anomaly route

The Docker build copies `ml/sanket_ml` into the backend image and installs the
backend lockfile. The local launcher previously left that source tree off
the backend's import path. The launcher now prepends it and retains the
caller's Python paths. An import probe from the backend process failed before
that change and passed afterward.

With the module importable, a 120-week run in the original Windows backend
environment logged `No module named 'statsmodels'` and used the fallback.
The two approved direct requirements are pinned in the backend manifest and
lockfile. The standard 90-day route window still yields fewer than 104 weekly
points, even for workspaces with years of history. Missing sales weeks can
further reduce the number of observed weekly buckets.

The recommendation for short histories is to keep the existing
simple method and label it “Unusual sales compared with recent weeks” wherever
it is presented. Exposing the method as a new API field, increasing the default
read window, or deciding how to represent missing sales weeks needs a separate
decision. The detector's regression tests confirm execution and normalized
scores. A trial spike was absorbed by the STL seasonal component in one
120-week synthetic series, so this change does not establish sensitivity to
all demand shocks.

Proposed Windows CPython 3.14 x64 transfer, based on PyPI release metadata.
The lock also resolves other platforms, while the download below targets
the local Windows environment.

| PyPI release | Wheel bytes |
|---|---:|
| [scikit-learn 1.9.1](https://pypi.org/project/scikit-learn/1.9.1/) | 8,377,024 |
| [statsmodels 0.14.6](https://pypi.org/project/statsmodels/0.14.6/) | 9,588,010 |
| [SciPy 1.18.1](https://pypi.org/project/scipy/1.18.1/) | 37,362,755 |
| [joblib 1.6.0](https://pypi.org/project/joblib/1.6.0/) | 306,115 |
| [threadpoolctl 3.8.0](https://pypi.org/project/threadpoolctl/3.8.0/) | 32,091 |
| [narwhals 2.29.0](https://pypi.org/project/narwhals/2.29.0/) | 501,718 |
| [patsy 1.0.3](https://pypi.org/project/patsy/1.0.3/) | 233,318 |
| [cloudpickle 3.1.2](https://pypi.org/project/cloudpickle/3.1.2/), required by joblib in the resolved lock | 22,228 |
| Total before cache reuse | 56,423,259 |

The cloudpickle wheel was already in the local cache and installed with
`uv pip install --offline --no-deps`. The seven other pinned packages are
the approved PyPI installation.

## Trained route decision (B8)

The inference service requests a `champion` manifest for the trained route.
The trainer writes candidate manifests and records skill against seasonal
naive. No publisher in the normal training path promotes one.

| Option | Benefit | Cost |
|---|---|---|
| A. Keep the route and add tenant-specific promotion | Can serve a trained or ensemble model where enough tenant history shows an advantage. | Needs an explicit promotion contract, comparable time folds against seasonal naive and the incumbent zero-shot model, aligned coverage, verified artifacts and rollback. Needs approval before implementation. |
| B. Retire the trained HTTP route after checking callers | Reduces artifact-loading and dependency overhead in the inference service while keeping training as an offline workflow. | API removal requires approval. Check clients and artifact use, and plan how the route would be restored if promotion is later approved. |

Recommendation for this phase is to defer a change to the contract. Choose A
if tenant-trained forecasting is a near-term product requirement. Choose B if
the goal is a lean zero-shot service and caller checks support removal.

## Dependency audit

- The ML image installs the full package with `pip install .`. There is no
  local SANKET inference image in the `docker images` listing, so there is no
  image-size baseline yet. Take same-base, same-model before and after
  measurements once pulls and package downloads have been approved.
- `darts`, `mlforecast`, `prefect` and `polars` have no application imports in
  the inspected ML source. Keep direct requirements only where an entry point
  actually imports them. Installed NeuralForecast 3.1.9 declares
  `pytorch-lightning`, `utilsforecast` and `ray[train,tune]`. StatsForecast
  2.0.1 also declares `utilsforecast` and `statsmodels`. Removing a top-level
  requirement therefore does not remove those packages from training.
- Proposed `train` extra includes MLflow, OR-Tools, the forecasting training
  libraries and their dependencies. A `research` extra can carry optional
  causal inference, SHAP and RLlib for any retained code. Before changing the
  inference image, check signed artifact deserialization against the runtime
  dependency list and resolve the B8 route decision.
- The backend manifest directly lists `orjson`. No source import or response
  class reference was found. Remove it in an approved dependency commit and
  verify the lock and response behavior.
- On this checkout, `npm.cmd audit --json` returned 47 findings (3 critical,
  26 high, 17 moderate, 1 low) and exited 1. That count is the registry report
  for the current lock and includes development paths. Dependency upgrades
  and their tests remain pending. `pip-audit` and Trivy require approval for
  downloads.
- `npm.cmd audit --omit=dev --json` returned 16 findings on runtime dependency
  paths (1 critical, 9 high, 6 moderate). Direct packages named by that report
  were axios, ExcelJS, Firebase, React Router and Zod. Verify supported fixes
  for those packages before considering the resolver's proposed major changes.
- `npm.cmd outdated --json` identified patch and minor updates for axios,
  Papa Parse, TanStack Query and PostCSS. Plan the major migrations for React,
  React Router, Firebase, Recharts, Vite, Vitest, TypeScript and Tailwind
  separately and rerun the frontend checks after each major.

## Housekeeping

Logical file bytes summed with PowerShell `Get-ChildItem -Recurse -File -Force`
and `Measure-Object -Property Length -Sum` on the requested folders.

| Path | Bytes |
|---|---:|
| `backend/test_venv` | 39,883,615 |
| `backend/.ci_venv` | 249,023,253 |
| `backend/ml/venv` | 2,238,253,275 |
| `backend/ml/lightning_logs` | 853,617 |
| `_to_delete` | 18,607,208 |
| `archive` | 119,395 |
| `backups` | 45,330,474 |
| `scratch` | 756,048 |
| `tmp` | 48,696,472 |
| `output` | 11,833,918 |

Keep the active ML environment at `backend/ml/.venv`. A future ignore rule for
`backend/ml/lightning_logs/` needs to be applied with care because
`.gitignore` already has working-tree edits. The locally staged backup
deletion also needs to remain in the owner's index.

The backend's setting is `DEEPSEEK_API_KEY`. To move the key, open the
git-ignored `backend/.env` locally, set `DEEPSEEK_API_KEY` to the existing
value, and restart the local backend from its usual working directory. The
source key file was left untouched.

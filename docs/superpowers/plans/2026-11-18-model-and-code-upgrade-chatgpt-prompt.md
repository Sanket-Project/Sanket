You are upgrading the forecasting models, the unused code and the packages of SANKET, our forecasting and supply-chain SaaS.

- Repo: `C:\Users\admin\Desktop\Prisma` (Windows; Git Bash and PowerShell available)
- Start from branch `audit/2026-11-16-fable`. Create your own branch in this same checkout: `git switch -c upgrade/2026-11-18-models`. Do not use a clean worktree; the working tree holds my uncommitted work and you must build on it, not around it.
- The facts below were checked on 18 Nov 2026. Leaderboards and model releases change monthly, so re-verify anything that is about the outside world before you act on it.

## Read first, in this order

1. `AGENTS.md`. It is authoritative and binds you. If you cannot invoke Superpowers skills, follow its §3 workflows by hand and say which step you are on: brainstorm, then plan, then strict TDD (failing test first), systematic debugging, and verification before claiming anything is done.
2. `CLAUDE.md` (project conventions; the gstack parts do not apply to you).
3. The audit that this work continues, in `docs/audit/2026-11-16-fable/`: `REPORT.md`, `accuracy_report.md`, `baseline_scorecard.md`, `phase2_bugs.md`.

## What I want

1. **The served forecasting model is the best one available today**, proven on our data rather than on a leaderboard.
2. **The model zoo is modernised.** The old, never-used models are replaced with current ones and used where they actually help.
3. **Things that are wired in but broken get fixed.** The anomaly detector is the main one.
4. **Code that never runs is either wired in or deleted**, frontend included.
5. **Packages are slimmed and upgraded.**

## Rules that are not negotiable

- **Our data decides, not leaderboards.** A model only replaces another if it wins on our frozen evaluation harness (below). If nothing beats Chronos-2, Chronos-2 stays, and that is a valid outcome. Say so plainly.
- **No fabricated or unmeasured numbers.** Every metric you report must come from a command you name, and anyone must be able to rerun it.
- **No leakage.** Choose on the `validation` split. Run the `test` split once per final candidate, only for the final report.
- **Licence gate.** We are a commercial SaaS. A model is excluded unless its weights' licence allows commercial production use. Record the licence and its conditions for every candidate.
- **Ask me first, and wait for a yes, before:**
  - any download of model weights or packages (state the name, source and size);
  - deleting any file;
  - adding or removing a dependency;
  - any schema or API change;
  - switching the served model.
- **Never push, deploy or touch production.**
- **Git hygiene.**
  - The tree is dirty with my work, and I keep staged changes in the index.
  - Commit only files you changed, by path: `git commit -m "..." -- <paths>`.
  - Never use `git add -A`, `git add .`, `git stash`, `git reset`, `git checkout -- <file>` or `git restore` on files you did not change.
  - One commit per finished step.
- **Fail honestly.** Never show a placeholder or synthetic number in the product.
- **Other project rules:** RLS stays untouched; icons only from `frontend/src/components/ui/icons.tsx`; no live payment keys.
- **Never open, print or copy `DeepSeek API Key.txt`** in the repo root.

## Facts you can rely on (as of 18 Nov 2026)

**What serves today**
- The only model that produces customer forecasts is **Chronos-2**, used zero-shot (pretrained, never trained on our data).
  - Model setting: `backend/ml/sanket_ml/config.py:71`, `amazon/chronos-2` pinned to revision `29ec3766`.
  - Cross-learning across one tenant's SKUs: `config.py:124`.
  - Loaded through `BaseChronosPipeline` in `backend/ml/sanket_ml/inference/zero_shot.py`, which returns direct P10/P50/P90.
  - Served by `POST /forecast/zero-shot` in `inference/api.py`.
  - The serving switch was commit `cd1e377`; `git show --stat cd1e377` lists every file a model switch must touch (config, loader, Dockerfile, compose, `backend/scripts/dev_stack.py`, staging deploy settings, tests).
- The trained-model route `POST /forecast` never succeeds, because `inference/service.py:120` requires an artifact in state `champion` and nothing ever writes it (bug B8).
- Every forecast consumer goes through the ML service, so a serving switch reaches all of them: forecast board, buy plan and decisions, hybrid scenario, accuracy.

**Evaluation harness**
- Location: `backend/ml/benchmarks/harness/`. Model adapters are in `models.py`; follow the existing `chronos2` / `chronos2_cross` adapters.
- Datasets are frozen parquet snapshots in `data/benchmarks/snapshots/`, pinned by hash in `datasets.lock.json`:
  - `swecha-demo` (fashion, about one year);
  - `sample-ethnicwear` (short history);
  - `m5-weekly` (real Walmart data).
- Both fashion datasets look generated. M5 is the only real-sales check.
- Run from `backend/ml` with `HF_HUB_OFFLINE=1` (unset it only for an approved download):
  ```
  .venv/Scripts/python.exe -X utf8 -m benchmarks.harness.run --dataset <name> --split validation --models <a,b,c> --out <dir>
  ```
  The exact commands for every dataset are at the end of `docs/audit/2026-11-16-fable/accuracy_report.md`; reuse their flags (for example, ethnicwear needs `--horizon 4 --step 2 --min-train 8 --n-test 2`).
- `test_runs.log` records every test-split run. It is git-ignored by `*.log`, so add it with `-f`.

**Current scores to beat (Chronos-2 with cross-learning)**

| Split | Metric | swecha-demo | sample-ethnicwear | m5-weekly |
|---|---|---|---|---|
| Validation | WAPE | 20.4 | 14.2 | 53.2 |
| Validation | Quantile loss (QL) | 7.16 | 1.09 | 4.35 |
| Validation | 80% band coverage | 82.3% | 92.4% | 73.8% |
| Test | WAPE | 17.8 | 13.0 | 49.1 |

**What "better" can realistically mean**
- The swecha-demo headline score is 82/100 (100 − SKU-week WAPE).
- The leaderboard gap between Chronos-2 and today's best open model suggests roughly +1 point, not +13. 95 at SKU-week level is not a realistic target.
- Do not change the metric or the aggregation level to reach a number. The store-wide total is already about 95; report it separately if useful.

**Environment gotchas**
- Use `backend/ml/.venv` for ML work. Backend tests use testcontainers, so Docker Desktop must be running before `uv run pytest`.
- The harness `chronos` adapter follows `ML_CHRONOS_REPO`. For a t5-small column, pin `ML_CHRONOS_REPO=amazon/chronos-t5-small ML_ZERO_SHOT_CROSS_LEARNING=false`.
- Duplicate dev stacks fight over ports :8000, :8001, :8010 and :5173. Before trusting any live test, check which process owns the port.
- The ML service must restart to load a new model.
- C: had about 5 GB free on 17 Nov. Check free space before any download.

## Phase 1: pick the best served model

**Candidates found on 18 Nov 2026**

The score is the MASE skill score from a fev-bench leaderboard mirror (tsfm.ai, loaded 17 Nov 2026); higher is better. The official space did not load, so re-check it.

| Model | fev-bench score | Weights | Licence |
|---|---|---|---|
| Timestral-209M (Mistral, Oct 2026) | 39.49 | `mistralai/Timestral-209M` (also 5M, 28M, 123M); code from `github.com/mistralai/timestral`, not on PyPI, so pin a commit | "Modified MIT": rights end if company monthly revenue exceeds $20M; attribution required. Commercially usable for us now |
| t0-gamma (The Forecasting Company, Oct 2026) | 37.99 | `theforecastingcompany/t0-gamma` | Apache-2.0 |
| **Chronos-2 (served)** | **35.50** | `amazon/chronos-2` | Apache-2.0 |
| TiRex-2 (NX-AI) | 33.74 | `NX-AI/TiRex-2`, PyPI `tirex-2` | Apache-2.0 |
| Toto 2.0 2.5B (Datadog, May 2026) | 32.54 | collection `Datadog/toto-20` | Apache-2.0 |
| TimesFM-3 (Google, Aug 2026) | 37.82 | `google/timesfm-3.0-pytorch` | **Excluded**: TimesFM Non-Commercial License v1.0 |

The leaderboard's top entries (TimeRSI-1.5, ci-proto, timeh2o-v1, PDM-Nano) could not be identified. Include them only if you find public weights with a commercial licence.

**Steps**

1. Re-check the official fev-bench and GIFT-Eval leaderboards and each licence. Add any newer model that passes the licence gate.
   - Write `docs/audit/2026-11-18-model-upgrade/candidates.md` with sources, dates and licence terms.
   - Remember that leaderboard results are mostly the makers' own claims.
2. Ask me to approve the downloads. List each repo, its source, its size and the pinned revision.
3. Add one harness adapter per candidate, with a test, following the existing Chronos-2 adapters.
   - Pin the package version and the model revision; never `main`.
   - Also add an optional "median of the top two" ensemble candidate.
4. Run validation on all three datasets, with `chronos2_cross` as the reference.
   - Record WAPE, QL, band coverage, bias and CPU time.
   - Results go in `docs/audit/2026-11-18-model-upgrade/phase1/<run>/`.
5. Decision rule, written down before you look at results:
   - A candidate replaces Chronos-2 only if it has **lower quantile loss on at least 2 of the 3 datasets**;
   - its WAPE is not more than 0.5 points worse on any dataset;
   - its band coverage stays between 75% and 90%;
   - and its CPU time is no more than 2× Chronos-2's.
   - On a tie, keep Chronos-2.
6. **Stop and show me the validation table and your recommendation.**
7. After my yes:
   - Run the test split once, for the winner and for Chronos-2.
   - Switch serving in every place `cd1e377` touched, keeping Chronos-2 selectable as a fallback setting.
   - Add serving tests in the style of `backend/ml/tests/test_zero_shot_quantile_models.py`.
   - Restart the ML service and verify a real forecast end to end: forecast board, buy plan, hybrid scenario and the accuracy endpoint.
8. Write the before/after report in the style of `accuracy_report.md`, including a worked example on a median SKU (`benchmarks.harness.example`).

## Phase 2: modernise the model zoo (`backend/ml/sanket_ml/models/`)

What exists and has never served:
- Statistical: ETS, Croston/SBA, naive (statsforecast).
- LightGBM.
- Deep learning: N-HiTS, TFT, DeepAR (neuralforecast). They need 104 weeks of history, and DeepAR is too slow.
- Foundation wrappers pointing at old models whose packages are not even installed:
  - TimesFM **1.0** (`google/timesfm-1.0-200m-pytorch`);
  - Moirai **1.1** (`Salesforce/moirai-1.1-R-large`);
  - Lag-Llama.
- An old, unbatched Chronos zoo wrapper that crashed at 9 GB (B6).
- ADIDA (benchmarks only), a stacked ensemble and `meta_learner.py` (imported nowhere).

Do this:
1. Replace the TimesFM 1.0, Moirai 1.1 and Lag-Llama wrappers with zoo entries for the Phase 1 candidates that passed the licence gate. Share one loader between serving, the harness and the zoo; do not write a second copy. Ask before deleting the old files.
2. Rewrite or remove the old Chronos zoo wrapper so it uses the serving loader with batching.
3. Pin every model revision in `config.py`. No `main`.
4. Slow and intermittent sellers are the weakest segment (62–65% WAPE on M5 intermittent and lumpy series). Fix the Croston hang (B5), or evaluate TSB/IMAPA from statsforecast on M5's intermittent segment. Keep it only if it wins there.
5. Update the industry stacks in `sanket_ml/registry.py` (around line 63) so they name only models that exist and run.
6. Promotion path (B8): **propose, do not build yet.**
   - Option A: a trained or ensemble model serves only after beating seasonal naive and the served zero-shot model on that tenant's own rolling backtest.
   - Option B: delete the trained route.
   - Write the trade-offs and wait for me.
7. Rerun the zoo benchmark so `REPORT.md`'s model-by-model table reflects reality.

## Phase 3: fix what is wired in but broken

**Anomaly detection never uses its Isolation Forest.** The route is `backend/app/routers/anomaly.py:29`; the model is in `backend/ml/sanket_ml/models/anomaly_detector.py`. It always falls back to a z-score rule because:
1. The backend environment has neither `scikit-learn` nor `statsmodels`; they are in neither `backend/pyproject.toml` nor `uv.lock`.
2. Line 61 calls `scores.ptp()`, which NumPy 2.x removed (installed version: 2.4.6). Use `np.ptp(scores)`.
3. It needs at least 104 weeks of history, so year-old workspaces always get the fallback.

Steps:
- Write the failing test first: a 120-week series must go through the Isolation Forest path.
- Then add the two packages (ask first), regenerate `uv.lock` and fix line 61.
- Propose what should happen under 104 weeks and ask me. If the fallback stays, it must say honestly that it is a simpler method.

## Phase 4: code that never runs

Found by a static import trace from `app.main`, `app.workers.forecast_worker` and `sanket_ml.inference.api`, counting lazy imports. Re-verify each item before acting: grep for string-based and dynamic imports, scripts and tests.

**ML and backend, imported by nothing**
- `sanket_ml/causal/` (DoWhy, EconML uplift)
- `models/price_elasticity.py`
- `optimization/rl_replenishment.py` (Ray RLlib PPO)
- `optimization/multi_echelon.py`
- `monitoring/drift.py`, `monitoring/metrics.py`
- `inference/explanations.py` (SHAP)
- `inference/ranker.py`
- `models/meta_learner.py`
- `realtime/progress_publisher.py`
- `training/pretraining.py`
- `backend/app/services/data_quality.py`
- `backend/app/core/firebase.py`
- `backend/app/core/sql_replay.py`

**Reached only by tests**
- `app/services/integrations/v2/valuation.py`
- `sanket_ml/industry/agrocenter.py`

**Reached only by offline scripts**
- The industry orchestrators in `sanket_ml/industry/`;
- `optimization/markdown.py`, `replenishment.py`, `safety_stock.py`;
- the training pipeline and the registry.

**Frontend: not reachable from `src/main.tsx`** (34 of 258 files)
- `/` redirects to `/login`, so `pages/LandingPage.tsx` (875 lines), `pages/landing/LiveConsoleLanding.tsx` (571 lines) and all of `pages/landing/sections/*` never show.
- The industry dashboards in `pages/industries/` are not routed: Fashion, Electronics, Pharma, Hardware, and `AgrocenterdDashboard.tsx`, whose name has a typo.
- Unused components:
  - `components/alerts/ShortageAlertBanner.tsx`
  - `components/auth/IndustryPicker.tsx`, `RoleGuard.tsx`
  - `components/charts/CategoryBar.tsx`
  - `components/dashboard/`: `SalesKpiRow`, `ConfidenceGauge`, `ExpiryTimeline`, `IndustryHero`, `InsightCallout`, `RankedCategories`, `WeekdayActivity`, `WhatsAppStatus`, `IndustryBoundary`
  - `components/onboarding/ReadinessPanel.tsx`
  - `components/realtime/EventFeed.tsx`
  - `components/layout/CurrencyMenu.tsx`
  - `components/ai/ScenarioAssistant.tsx`
  - `utils/whatsAppReadiness.ts`

**Steps**
1. Write `docs/audit/2026-11-18-model-upgrade/unused-code.md`: one row per item, with a recommendation of **Wire in**, **Keep offline** or **Delete** and a one-line reason.
   - Wire-in only where there is real product value and real data behind it. For example, drift and accuracy alerts on the existing `GET /forecast/accuracy`, or a shortage banner fed by real stock.
   - Before proposing to route the industry dashboards, read `docs/superpowers/specs/2026-08-31-industry-scoped-workspace-design.md`.
   - Ask me whether we want a public landing page in this SPA at all.
2. **Stop and wait for my decisions.** Then do it. Tests that only cover deleted code go with it. Wired-in features get tests first.

## Phase 5: packages

**ML (`backend/ml/pyproject.toml`).** The Dockerfile runs `pip install .`, so the serving image carries everything.
- Never imported by any code: `darts`, `mlforecast`, `utilsforecast`, `prefect`, `polars`, `pytorch-lightning`. Check whether neuralforecast needs any of them transitively.
- Imported only by the dead code above: `ray[rllib]`, `gymnasium`, `dowhy`, `econml`, `shap`.
- Offline only: `mlflow`, `ortools`, `neuralforecast`, `statsforecast`, `lightgbm`.
- Split them into a serving core plus optional extras, for example `train` and `research`. Make the Dockerfile install only the serving core. Measure the image size before and after with real `docker images` numbers.

**Backend.** `orjson` appears unused. Check, and remove it if so.

**Upgrades.**
- Bump to current stable versions and regenerate the lockfiles.
- Frontend: fix the 37 `npm audit` advisories (finding S5), upgrading runtime packages together; then work through `npm outdated`, one major version bump at a time, with tests after each.
- `pip-audit` and a Trivy container scan need my approval to install or download.

## Phase 6: housekeeping (list sizes, ask before deleting anything)

- Extra environments: `backend/test_venv`, `backend/.ci_venv`, `backend/ml/venv` (the ML service uses `.venv`).
- `backend/ml/lightning_logs` (also add it to `.gitignore`).
- Root folders `_to_delete`, `archive`, `backups`, `scratch`, `tmp`, `output`.
- `DeepSeek API Key.txt`: do not open it. Find the setting name for the LLM key in `backend/app/config.py` and tell me how to move the key into `backend/.env`. I will move it and delete the file myself.

## Out of scope

- Feeding external signals into the forecast. They have no point-in-time history yet, so the hybrid stays a labelled scenario.
- Festival or promotion covariates. These wait for a real customer's data; do not tune on generated data.
- Changing the accuracy metric.
- Changing the LLM provider.

## Before you say anything is done

Run all of these and report the real output, failures included:
- `cd frontend && npm run typecheck && npm run lint && npm test`
- `cd backend && uv run pytest` (Docker Desktop running)
- `cd backend/ml && .venv/Scripts/python.exe -m pytest tests -q`
- The harness runs behind every number you quote.

Finish with `docs/audit/2026-11-18-model-upgrade/REPORT.md`. It must cover:
- what changed and why;
- a before/after table;
- what you deleted;
- what you skipped and why;
- the commits;
- open questions for me.

Use commit messages in this style: `feat(ml): ...`, `refactor(ml): remove unused ...`, `chore(deps): ...`, `fix(anomaly): ...`.

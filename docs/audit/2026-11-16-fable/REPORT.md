# SANKET audit 2026-11-16 — final report

Branch `audit/2026-11-16-fable`. Started 16 Nov 2026, finished 17 Nov 2026.
Nothing was pushed or deployed. Detailed files in this folder:
[recon](recon.md) · [baseline scorecard](baseline_scorecard.md) ·
[Phase 1 security](phase1_security.md) · [Phase 2 bugs](phase2_bugs.md) ·
[accuracy report](accuracy_report.md) · [Phase 4 UX](phase4_ux.md).

## Executive summary

**The number customers see can now be more accurate, with a range that means
what it says.** The forecast was Chronos t5-small zero-shot; nothing else ever
served. The serving code is now set up for **Chronos-2** (in the working tree,
not yet committed or restarted; see "Commits"), chosen on validation backtests
and confirmed once on held-out test weeks:

| Held-out test data, 13 weeks ahead | Before | After |
|---|---|---|
| Fashion workspace (swecha-demo), accuracy = 100 − WAPE | 80 / 100 | **82 / 100** |
| Real retail SKUs (Walmart M5), accuracy = 100 − WAPE | 47 / 100 | **51 / 100** |
| Share of actual weeks inside the "80%" likely range (fashion) | 66% | **79%** |
| Systematic bias (fashion) | −6.9% | **−0.9%** |
| CPU time for 36 SKUs × 5 origins | 140 s | **8 s** |

Store-wide weekly totals are far more accurate than single SKUs (about 95/100 on
the fashion data). Both local workspaces look generated, so **there is still no
accuracy figure on a real SANKET customer**; M5 is the real-data check.

**Two High-severity data bugs inflated demand** for every connected shop:
Shopify counted cancelled, test, gift-card and refunded units (B1), and
WooCommerce counted unpaid, failed, cancelled and refunded orders (B9). Both
fixed with tests. **One High security finding**: invited viewers could delete
SKUs and disconnect integrations (S1); viewers are now read-only on every write
route by default.

**Not changed and why:** external signals still do not touch the forecast (no
point-in-time signal history exists to prove they help, so the hybrid stays a
labelled scenario); conformal band calibration helped only on long histories and
was not shipped; trained zoo models still never serve (no promotion path, B8).
The serving change is **not committed**: it sits in files that already held
your earlier uncommitted ML work (see "Commits" below).

## Security findings (Phase 1)

| ID | Severity | Location | Finding | Status |
|---|---|---|---|---|
| S1 | **High** | most mutating routers; fix in `backend/app/middleware/tenant_context.py`, `backend/app/core/rbac.py` | Most write endpoints had no role check, so an invited **viewer** could delete SKUs, disconnect Shopify or any integration, and start forecast refreshes. | **Fixed (test)**: viewers are read-only by default on every write route; a short allowlist keeps their own session, preferences and compute-only requests. Analyst-level gaps wait for your role-matrix decision |
| S7 | Medium | `alembic/versions/64b00842a1e6_add_bypass_rls_to_policies.py:110-114`; `routers/trends.py:287` | The `trend_signals` modify policy lets any tenant session insert, update or delete the **global** rows every tenant reads; any member can force the shared global signal fetch. | Open: policy migration proposed |
| S2 | Low | `core/webhook_replay.py:70-79` | Shopify replay protection fails open (dedupe key not covered by the HMAC; Redis down). Cannot double-count, can roll an order back. | Open: proposal in phase1 file |
| S3 | Low | `ml/sanket_ml/models/base.py:90-92` | Unused `joblib.load` without integrity check. | Open: delete or route through the verifier |
| S4 | Low | `docker-compose.yml` | ML API published on all interfaces; `/health` and `/metrics` unauthenticated. | **Fixed**: bound to `127.0.0.1` |
| S5 | Low | `frontend/package.json` | `npm audit`: 37 advisories, none reachable in the shipped app on current evidence. | Open: upgrade runtime packages together |
| S6 | Info | `ml/sanket_ml/inference/api.py:262-271` | ML API trusts the caller's `tenant_id` behind one service token. | Accepted |

Checked and sound: RLS bypass helpers, background-worker tenant discovery,
industry-header escalation, dev-login and sandbox gating, webhook signatures,
SQL-connector SSRF, JWT pinning and revocation, `audit_log` grants (live DB).
Not checked: WebSocket scoping, pgvector queries, Redis keys, Shopify OAuth
state, XLSX bombs, CSV formula escaping coverage, CORS and rate limits in
production config, Python and container scans (`pip-audit` and Trivy need a
download you have not approved yet).

## Bug findings (Phase 2)

| ID | Severity | Location | Finding | Status |
|---|---|---|---|---|
| B1 | **High** | `backend/app/services/integrations/shopify_sync.py:87` | Shopify counted cancelled and test orders, gift cards and refunded units as sales, and recorded list price as net revenue. | **Fixed (test)** |
| B9 | **High** | `backend/app/services/integrations/woocommerce_sync.py:92` | WooCommerce counted unpaid, failed, cancelled, refunded and draft orders as sales. | **Fixed (test)**; partial refunds still open |
| B2 | Medium | `shopify_sync.py` poll and webhook paths | An order cancelled after ingestion kept its sales rows. | **Fixed (test)** |
| B5 | Medium | Croston wrapper | Hangs when a worker runs out of memory. Offline only. | Open |
| B6 | Medium | `ml/sanket_ml/models/foundation/chronos.py` | Zoo Chronos wrapper is unbatched and crashed at 9 GB. Offline only. | Open |
| B8 | Medium | `inference/service.py:120` | No promotion path: trained models never serve and the naive-skill gate is never consulted. | Open by design; proposal below |
| B3 | Low | Shopify poller | Polls by `created_at`, so it misses later refunds if a webhook is lost. | Open |
| B4 | Low | weekly bucketing | Shopify orders placed 00:00–05:29 IST on a Monday land in the previous week; uploads do not. | Open (needs a tenant time zone) |
| B7 | Info | registry | Model-by-model status, below. | Recorded |

## Model-by-model status

| Model | Status | Evidence |
|---|---|---|
| Chronos-2 zero-shot | **Serves customers** after this audit (uncommitted, see below) | `accuracy_report.md` |
| Chronos t5-small zero-shot | Served before this audit; still selectable by `ML_CHRONOS_REPO` | baseline scorecard |
| Chronos-Bolt small | Works through serving and harness; not chosen | accuracy report |
| ETS | Works offline; never serves | zoo run, WAPE 23.4 |
| LightGBM | Works offline; never serves | zoo run, WAPE 25.9 |
| Seasonal naive | Works offline; is the FVA reference | zoo run |
| N-HiTS, TFT | Need 104 training weeks; cannot run on 54–67-week SKUs | zoo runs |
| DeepAR | Did not finish in 40 minutes on 36 SKUs | driver log |
| Croston/SBA | Hangs on worker `MemoryError` (B5) | driver log |
| TimesFM, Lag-Llama, Moirai | Registered, packages not installed: stubs here | zoo runs |
| ADIDA | Code exists, not registered | `registry.list_all()` |
| StackedEnsemble, meta-learner | Code exists and is constrained correctly; never serves (B8) | `models/ensemble.py:121-126` |
| Hybrid (signals) | Hand-set multiplier saved as a labelled scenario; not validated, not in decisions | recon |

## Accuracy (Phase 3)

Full report: [accuracy_report.md](accuracy_report.md). Test split, run once:

| Dataset · horizon | t5-small (before) | **Chronos-2 (after)** | Band holds, before → after |
|---|---|---|---|
| swecha-demo · 13 wk | 19.9 | **17.8** | 66.5 → 79.1 |
| sample-ethnicwear · 4 wk | 13.7 | **13.0** | 67.7 → 86.7 |
| m5-weekly (real) · 13 wk | 52.6 | **49.1** | 73.1 → 73.3 |
| swecha-demo · 26 wk (2 origins) | 22.0 | **20.0** | 66.1 → 81.8 |
| swecha-demo · 52 wk (1 origin) | **23.8** | 24.7 | 63.2 → 77.3 |

Signal ablation table: **not measurable**. No external signal has point-in-time
history (146 Google Trends rows from a single day), so no with/without backtest
can be run without leakage. Kept: Chronos-2 with cross-learning, Shopify and
WooCommerce demand cleaning. Reverted: conformal calibration (band 75→80% on M5,
but 81→71% on swecha-demo). Weak spots: intermittent and slow sellers, residual
under-forecasting on real retail (−15%), weeks 14–52, and no real Indian data.

## Doc vs code discrepancies

| Claim in docs | What the code or data shows |
|---|---|
| "11 models" | 11 registry names; 3 cannot import here; ADIDA unregistered; none served until this audit, and now only Chronos-2 |
| Ensemble WAPE 14.20% / 18.42% | Neither figure appears in `docs/`; no script or result produces them |
| Seasonal naive 22.57% / 25.41% | `docs/AI_STRATEGY.md:85-86`, 40 synthetic series; 25.41 is plain naive, not seasonal |
| Swecha Chronos 13.80% vs naive 41.46% | Not reproducible; on the frozen swecha-demo snapshot t5-small scores 19.9–23.3 and seasonal naive 25.4 |
| 12 vs 7 signal connectors | 12 connector instances from 10 files; only Google Trends has written rows locally; none feeds the forecast |
| Open-Meteo vs OpenWeatherMap | Open-Meteo |
| Quarterly vs monthly partitions | Quarterly |
| Landing page "Forecast accuracy 89.9%" | Unmeasured; removed (U1) |
| `rbac.py`: "viewer — read-only" | Was not enforced on most writes; now is (S1) |

## UI/UX (Phase 4)

Implemented: U1 (removed the unmeasured 89.9% accuracy claim, with a test) and
U2 (viewers get an honest read-only message). Proposed for approval, details in
`phase4_ux.md`: P1 a per-SKU "How accurate is this?" panel on the existing but
unused `GET /forecast/accuracy`; P2 expected accuracy at onboarding; P3 forecast
vs actual over time; P4 "8 weeks in 10" wording for the likely range; P5 hide
write controls for viewers; P6 overrides with reasons (schema change); P7 "Why
this number", once signals are real features.

## Prioritised remaining work

1. **Decide how to commit the serving change** (Chronos-2) together with your
   earlier uncommitted ML fixes it is interleaved with. Until it is committed and
   the ML service restarted, customers still get t5-small. The dev stack running
   since 14:38 still has t5-small loaded.
2. **Get one real customer export** (Shopify or CSV with 52+ weeks) and rerun the
   harness on it. Every fashion number here is on data that looks generated.
3. **S1 role matrix**: decide analyst import rights and viewer alert acknowledgement,
   then close the analyst-level gaps in Appendix A of the security file.
4. **S7**: migration to stop tenant sessions writing global `trend_signals` rows.
5. **P1**: per-SKU "How accurate is this?" on the existing `GET /forecast/accuracy`.
6. **Accuracy next**: per-segment bias correction (M5 −15%), intermittent-demand
   methods (TSB/IMAPA) for slow sellers, calibration gated on 104+ weeks of history.
7. **Signals**: start storing point-in-time snapshots of each signal now, so an
   honest ablation is possible in a few months.
8. B3 (Shopify poll by `updated_at`), B4 (shop time zone), B5/B6 (offline zoo
   hangs and crash), S2, S3, S5 (dependency upgrades), and a promotion path with
   the naive-skill gate (B8) before any trained model serves.

## Reproduction

Every accuracy number: commands at the end of `baseline_scorecard.md` and
`accuracy_report.md`, run from `backend/ml` with `HF_HUB_OFFLINE=1`.
Every fix: the tests named in its row. Verification run for this report:

| Check (17 Nov, on the working tree) | Result |
|---|---|
| `cd frontend && npm run typecheck` | clean |
| `cd frontend && npm run lint` | 0 errors, 5 warnings, none in changed files |
| `cd frontend && npm test` | 896 passed, 149 files |
| `cd backend && uv run pytest` | 1,605 passed, 1 failed: `test_allocation.py::test_never_exceeds_supply_or_need` hit Hypothesis's "input generation is slow" health check (one draw took 2.25 s) while M5 backtests had the CPU saturated. Rerun alone: 9 of 9 passed. Not caused by this work, but not a clean full-suite run either |
| `cd backend/ml && python -m pytest tests -q` (includes `test_backtest_skill.py`) | 191 passed |

## Commits

On `audit/2026-11-16-fable`, by path, each through a temporary index so your
staged deletion and other uncommitted work stayed out:

| Commit | Content |
|---|---|
| `c46d2b5` | Phase 0: recon and baseline scorecard, baseline run results |
| `7c07147` | Phase 1: viewer read-only guard (S1), ML port on loopback (S4), security file |
| `0eef8d3` | Phase 2: Shopify and WooCommerce demand cleaning (B1, B2, B9), bugs file |
| `279e696` | Phase 4: landing accuracy claim removed (U1), UX file |
| Phase 3 commit (below) | harness: Chronos-Bolt/Chronos-2 adapters, `cal:` experiment, worked example; Phase 3 results; accuracy report; this report |

**Not committed: the serving change itself.** Switching production to
Chronos-2 touches `backend/ml/sanket_ml/config.py`, `inference/zero_shot.py`,
`tests/test_zero_shot_batching.py` and `backend/ml/Dockerfile`, and each of
those already held your earlier uncommitted ML work (pinned revisions, the
zero-filled-weeks change, the Monday calendar fix). My lines sit inside that
work (the new revision pins are inside your `pinned_chronos_revision`
validator), so they cannot be committed without it. They are in the working
tree with the deploy settings that go with them (`docker-compose.yml` model
lines, `backend/scripts/dev_stack.py`, the k8s staging overlay) and the new
test `backend/ml/tests/test_zero_shot_quantile_models.py`. Your local
`backend/ml/.env` (git-ignored) now also names Chronos-2. Commit them together
with your pending ML fixes when you review those.

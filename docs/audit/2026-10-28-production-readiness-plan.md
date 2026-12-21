# Approved production-readiness implementation plan

Design approved by the user on 2026-10-28. Follow the design in
`2026-10-28-production-readiness-design.md`. No numerical readiness claim until
all release gates have evidence. Each numbered task is intended as a 2–5 minute
test/change/review unit; repeat units for each affected caller or failure mode.

## Execution contract

Use isolated agent contexts for independent workstreams, with exclusive file
ownership. For each behavior: add a regression, run it RED for the intended
reason, implement the minimum fix, rerun GREEN, review diff, then continue.
Record commands/results and unresolved issues in a workstream evidence file.
Do not rotate live secrets, rewrite shared history, or mutate customer data.

## A. ML and serving (primary agent)

1. Regress client opt-in to unapproved trained serving; enforce server policy.
   Verify API tests prove artifacts are not loaded despite client flags.
2. Regress unsupported TimesFM serving; fail explicitly until a tested contract
   is installed. Verify both forecast endpoints and API compatibility.
3. Regress malformed quantiles/keys; validate before persistence and serving.
   Verify invalid input fails while legitimate deterministic zero bands pass.
4. Regress ensemble missing keys and invalid weights; union keys and renormalize
   per key. Verify model order does not lose SKUs or change output values.
5. Regress empty alignment/failed optimization; reject unusable ensembles.
   Verify meaningful failures instead of equal-weight silent fallback.
6. Regress LightGBM target-derived features; whitelist causal generated features.
   Verify fit/predict parity and exclusion of unknown numeric inputs.
7. Regress deep quantile names; select installed-library contracts exactly.
   Verify controlled wrapper output plus a bounded real fit if feasible.
8. Regress fold overlap; correct split indexes and validate short-series splits.
   Verify fold disjointness and calendar continuity.
9. Regress configuration loss; preserve model parameters when cloning folds.
   Verify nondefault parameters survive every fold.
10. Regress holdout-dependent training correction; split before preprocessing.
    Verify changing test values cannot change training targets.
11. Regress ensemble fitting on final-test truth; use distinct validation/test.
    Verify test perturbation cannot alter fitted weights.
12. Regress stale saved history; refit serving candidates on full eligible data.
    Verify saved artifact origin is after latest history and stores lineage.
13. Regress undefined metrics; return null and fit MASE scale per series on train.
    Verify consumers serialize and display missing metrics honestly.
14. Regress absent stock availability; avoid guessed stockout corrections.
    Verify explicit stockouts still work and unknown weeks remain unknown.
15. Regress reproducibility and missing lineage; seed sampling within request,
    record actual revisions/versions and production pin requirements.
    Verify repeated requests and concurrent request behavior.
16. Regress synthetic markdown defaults; refuse missing actual inputs.
    Verify no invented price elasticity/demand/inventory reaches output.

## B. Ingestion (independent agent)

17. Regress number corruption by representation; implement explicit conservative
    parsing, fractions rejected under integer schema. Verify each locale case.
18. Regress direct upload ambiguity; route it through existing reviewed-date
    contract. Verify frontend callers and nonambiguous legacy imports.
19. Regress partial corrupt sales import; reject before writes or use explicit
    reviewed quality policy; retain rejected-row counts and reasons.
20. Regress archive/file resource abuse; cap expanded bytes, rows and cells,
    validate file content before materialization. Verify adversarial fixtures.
21. Regress inconsistent SKU matching/reactivation; use explicit collision-safe
    matching and archived-state handling. Verify replay/idempotency neighbors.
22. Trace coverage metadata to forecast eligibility; implement safe existing
    interfaces or specify remaining schema task with concrete blocker evidence.
    Verify missing weeks are not silently declared observed zero demand.

## C. Security and isolation (independent agent)

23. Regress unsafe SQL/WooCommerce destinations; block private/loopback/metadata
    IPs including IPv6 and resolved hostnames. Verify no socket opens on rejection.
24. Regress DNS/redirect bypasses; enforce restrictions where connection is made,
    constrain transport/egress and sanitize driver errors. Verify redirect cases.
25. Inventory all pre-tenant/cross-tenant operations; separate tenant-scoped
    callers from narrowly authorized bootstrap/worker capabilities.
26. Add database exploit regression for old bypass GUC as sanket_app; migrate
    policies/capabilities while preserving auth, billing and webhook behavior.
    Split into one 2–5 minute unit per caller and verify each integration test.
27. Regress tracked secret files; remove tracked backup safely, add ignore/scan
    protections and rotation/history-cleanup runbook. Verify without printing values.
28. Verify startup fails for unsafe role configurations and document deployment
    egress/least-privilege requirements. Never bypass RLS with app superuser.

## D. Client honesty, accuracy and exports (independent agent)

29. Regress confidence query 500; implement error/retry distinct from empty.
    Verify component behavior and existing forecast page tests.
30. Regress portfolio subset/past-week scoring; aggregate all eligible SKUs and
    paginate detail separately. Verify bounds, denominator and future-week cutoff.
31. Regress misleading trust percentages; describe data readiness and unverified
    interval coverage; keep measured accuracy distinct. Verify UI contracts.
32. Regress CSV formulas, including whitespace/control prefixes; centralize safe
    string export and preserve genuine numbers. Verify all export routes.
33. Regress accuracy truncation; stable bounded queries with explicit totals or
    truncation metadata. Verify large-catalog behavior and client contracts.
34. Regress absent naive baseline; compute origin-causal last-value and seasonal
    naive on identical eligible cohorts. Verify no hindsight leakage and skill math.

## E. Integration, operations and release evidence (primary agent)

35. Bring up the local Docker runtime; run tests against disposable DB/Redis only.
    Verify Docker health and full migration chain before trusting DB results.
36. Locate representative client data, inspect schema and provenance without
    printing sensitive rows, then run leakage-free rolling-origin baselines.
    Verify dataset identity, eligible series, horizons, sample sizes and exclusions.
37. Inventory monitoring/retraining/health/queue gaps; add one tested capability
    per unit, preserving tenant fairness and bounded resource use.
38. Add CI tests and reproducible dependency configuration for changed contracts;
    verify Ruff/mypy/pytest and frontend typecheck/lint/tests/build.
39. Review all workstream diffs and findings ledger. Run real wrapper smoke tests,
    model-assisted E2E and migration/rollback checks where environment permits.
40. Produce release scorecard with fixed/pending/unverified for each PDF ID;
    list real-data, prospective validation, rotation, load and restore evidence.
    Never convert a skipped check or synthetic result into a production pass.

## Required final commands

- `frontend`: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`.
- `backend`: `uv run pytest`, Ruff and mypy over changed application code.
- `backend/ml`: `.venv/Scripts/python.exe -m pytest -q`, Ruff over ML code.
- `git diff --check`, systematic spec and quality review of every changed file.

When external evidence remains unavailable, finish all independently executable
repairs and report remaining gates honestly rather than claiming 9/10.

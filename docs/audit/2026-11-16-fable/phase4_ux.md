# Phase 4 — UI/UX for trust in the number

Audit of 2026-11-16, worked on 17 Nov 2026. The brief: suggest improvements,
implement small safe quick wins that follow `frontend/DESIGN.md`, and propose
larger redesigns for approval. The forecast-first glass redesign
(`docs/superpowers/specs/2026-11-16-forecast-first-glass-design.md`) is already
planned. Proposals here are written so they can go into that work rather than
compete with it.

## Implemented

| ID | What | Why | Evidence |
|---|---|---|---|
| U1 | The landing page's console mock-up showed **"Forecast accuracy 89.9%"** (`pages/landing/LiveConsoleLanding.tsx:132`). No run ever produced that figure, and the same page's engine section says accuracy is "measured, not asserted". The tile now shows a neutral count ("Locations 6"). | A made-up accuracy claim on the first page a buyer sees, contradicting our own copy. The measured numbers are in `accuracy_report.md`, and they are lower. | New test in `pages/LandingPage.test.tsx` fails on any accuracy percentage in the landing sources; it failed before the change. |
| U2 | Viewers now get an honest 403 ("Viewers have read-only access… ask an owner or admin") on every write, from the Phase 1 S1 fix. | Before, a viewer's click on Delete simply worked. | `backend/tests/test_rbac.py` |

## Proposed (need your approval; larger than a quick win)

| ID | Proposal | Builds on | Size |
|---|---|---|---|
| P1 | **"How accurate is this?"** per SKU and per workspace, in words: "Over the last 8 weeks this forecast was off by about 1 unit in 5 (WAPE 20%), and the likely range caught 8 of 10 weeks." Shown only once enough weeks are scored; until then, say how many weeks are left. | `GET /forecast/accuracy` already computes per-SKU WAPE, bias and band coverage against actuals, scoring only forecasts made before their week. **No frontend code calls it today.** | Medium: one hook, one panel, empty and partial states |
| P2 | **Expected accuracy at onboarding**, from history length: under 6 months of weekly history, say the forecast will lean on recent weeks only; 1 year or more, seasonal patterns can be learnt. Quote the ranges this audit measured (see `accuracy_report.md`), labelled as "typical on test data", not as a promise. | `StepBaseline.tsx` already says to check measured accuracy before using a forecast for orders. | Small-medium |
| P3 | **Forecast vs actual over time** on the SKU page: issued forecasts as a line, actual sales as dots, band shaded, so a customer sees the model being right (or not) week by week. | Same accuracy data; `ForecastChart` already draws the band. | Medium |
| P4 | **"Likely range" wording everywhere.** `ForecastChart` and `LocationForecastView` already say "Likely range"; `HybridForecasts.tsx` still says "P10/P50/P90 bands" in its description. One plain sentence wherever a band appears: "8 weeks in 10, sales should land inside this range." This is only true after the Phase 3 model change: the old model's "80%" band held about 65%. | Copy only | Small |
| P5 | **Hide write controls for viewers** instead of letting them click and get a 403. `ImportUploader`, `SmartImport` and the report senders already check the role; delete buttons, integration disconnect, forecast refresh and decision accept do not. | `useAuth` role, already used in 4 components | Small-medium, many files |
| P6 | **Override with a reason.** When a planner edits a forecast, ask why (promotion, known order, data error) and score the override against actuals like the model. | Needs a table for overrides: a schema change | Large |
| P7 | **"Why this number" panel** showing baseline, seasonality and each signal's contribution. Today, external signals do not touch the operational forecast at all (recon), so the honest panel has one line: "From your sales history (Chronos-2 zero-shot)". Build it when signals are learnt features, not before. | `WhyDialog.tsx` exists | Later |

## Not checked in this phase

WCAG AA contrast and keyboard paths, mobile layouts, and currency/locale
formatting were not audited here. The glass redesign plan carries its own
accessibility checks.

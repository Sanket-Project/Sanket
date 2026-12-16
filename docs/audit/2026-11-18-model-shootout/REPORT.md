# Forecast model shootout — 18 Nov 2026

**Recommendation: keep Chronos-2 with cross-learning as SANKET's single forecasting engine.**
No challenger passed the pre-registered rule on validation, and the held-out test confirmed it.

## Testing approach

Every model ran zero-shot through the same frozen harness with pinned Hugging Face
revisions, its publisher's default inference, 104 weeks of history, P10/P50/P90, and
four CPU threads in its own process. Each adapter reproduced its publisher's own API
exactly. Chronos-2 ran as served (cross-learning across a workspace) and per-SKU, like
the challengers. "Mistral" and "Timestral" are one family, so the fifth slot is Timestral-28M.

There were four datasets with rolling 13-week origins: swecha-demo, sample-ethnicwear, real
M5 Walmart weeks, and a new seeded panel of SANKET's five verticals that no model has seen.
M5 appears in the training collections behind Chronos-2 and Granite, so it may not be unseen for them. All models scored identical
SKU-weeks. The 95% CIs resample whole SKUs. The decision was frozen on validation before one test run.

## Results

QL is P10+P50+P90 pinball loss relative to served Chronos-2, as a geometric mean over the four datasets.

| Model | QL validation / test | Band holds | CPU × | Peak RAM | Licence |
|---|---:|---:|---:|---:|---|
| **Chronos-2, served** | 1.000 / 1.000 | 73–92% | 1.0 | 1.3 GB | Apache-2.0 |
| Chronos-2, per-SKU | 1.022 / 1.029 | 75–92% | 0.9 | 1.3 GB | Apache-2.0 |
| Timestral-209M | 1.021 / 1.001 | 82–88% | 1.9–2.1 | 2.0 GB | Rights lapse above $20M monthly revenue |
| Timestral-28M | 1.017 / 1.009 | 82–88% | 0.3–0.4 | 0.7 GB | Same |
| Granite PatchTST-FM-r2 | 0.996 / 1.004 | 76–87% | 10–13 | 3.8 GB | Apache-2.0 |
| Simons-297M | 1.015 / 1.016 | 82–96% | 4.4–5.5 | 2.7 GB | OpenMDW-1.1 |

## Comparison

- **Granite** ties on accuracy but costs ten times the CPU. It pads every series to 8,192 steps, takes no covariates, and pins an older Torch.
- **Simons** led on M5 and lost on agro (QL 1.24–1.53×). Its bands reached 96% on ethnicwear. It is five days old, and its PyPI name belongs to an unrelated package.
- **Timestral-28M** is the value runner-up. It uses a third of the CPU, its bands are better calibrated, and its test QL is within 1%. It failed the rule on swecha validation, by +2.0 WAPE points. Timestral-209M is about 1% better on test, at six times its cost.
- **Per-SKU Chronos-2** lost to served Chronos-2 everywhere. Cross-learning is the edge.

## Restructuring around Chronos-2

1. **One engine.** Retire the never-served trained zoo, the champion manifest, and the TimesFM/Moirai/Lag-Llama stubs.
2. **Cross-learn within a workspace only.** Never batch two tenants together. Group SKUs by category.
3. **Feed known-future covariates** (festivals, promotions, price) through Chronos-2 in place of the hand-set hybrid multiplier, kept only if the harness shows a gain.
4. **Calibrate bands per vertical.** Size lumpy hardware and agro reorders from P90, because point WAPE there is about 100%.
5. **Re-run this harness quarterly.** Timestral-28M is first in line, after a licence review.

Details: [validation](validation/summary.md) · [test](test/summary.md) · [frozen decision](validation/decision.md) · [reproduce](run_all.py)

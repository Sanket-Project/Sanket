# Frozen validation decision — 18 Nov 2026, before any test-split run

Rule (pre-registered in `docs/audit/2026-11-18-model-upgrade/candidates.md`, applied to
swecha-demo, sample-ethnicwear and m5-weekly): a challenger replaces the served Chronos-2
(cross-learning) only with lower QL on at least two datasets, WAPE at most 0.5 points higher on
each, 75–90% P10–P90 coverage on each, and at most 2× its CPU time on each. A tie keeps Chronos-2.

| Challenger | QL wins | Fails on |
|---|---:|---|
| Chronos-2 per-SKU | 0 of 3 | QL, coverage (ethnicwear 91.9%) |
| Timestral-209M | 2 of 3 | swecha WAPE +2.76, CPU 2.27× / 2.74× |
| Timestral-28M | 2 of 3 | swecha WAPE +2.02 only |
| Granite PatchTST-FM-r2 | 2 of 3 | swecha WAPE +0.83, CPU 11–19× |
| Simons-297M | 2 of 3 | swecha WAPE +3.02, ethnicwear coverage 95.2%, CPU 5–7× |

**Decision: keep Chronos-2 with cross-learning.** No model choice, setting or adapter changes
after this point. The test split is run once per model to confirm, not to choose.

Recorded caveat: the incumbent itself is outside the 75–90% coverage window on
sample-ethnicwear (92.4%) and m5-weekly (74.2%).

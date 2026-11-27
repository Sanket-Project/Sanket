# Sanket Week 1 forecast benchmark

The rolling-origin harness compares pinned Chronos‑2, Timestral‑28M, and Timestral‑209M checkpoints on identical SKU-weeks. It scores point error with MASE, probabilistic error with P10/P50/P90 pinball loss, and calibration with empirical P10–P90 and P90 coverage. The four-week moving average supplies a point forecast baseline. [Amazon Chronos‑2 model card](https://huggingface.co/amazon/chronos-2) · [Mistral Timestral model family](https://mistral.ai/news/timestral/)

## Results

The table shows simulated holding plus stockout cost per SKU-week. Each model is scored on the same inventory windows within a dataset.

| Validation dataset | Origins | Inventory SKU-weeks | Chronos‑2 | Timestral‑28M | Timestral‑209M |
| --- | ---: | ---: | ---: | ---: | ---: |
| [M5, 13 weeks](m5-weekly/scorecard.md) | 2 | 51,831 | 23.98 | 23.70 | **23.35** |
| [Sample ethnicwear, 4 weeks](sample-ethnicwear/scorecard.md) | 2 | 3,360 | 25.93 | 25.51 | **25.48** |
| [Swecha demo, 13 weeks](swecha-demo/scorecard.md) | 5 | 2,340 | **54.16** | 57.21 | 58.77 |

- On M5, Timestral‑209M cost 2.6% less than Chronos‑2. Its nominal 80% band covered 82.3% of weekly targets, compared with 75.3% for Chronos‑2. [M5 scorecard](m5-weekly/scorecard.md)
- On sample ethnicwear, Timestral‑209M had the lowest holding cost, and Chronos‑2 missed the fewest units. Timestral‑209M and Timestral‑28M differed by 0.1% in total cost. All three nominal 80% bands covered at least 88.0% of weekly targets. The inventory replay excluded 120 of 960 shared SKU-origin windows with unobserved weeks. [Sample ethnicwear scorecard](sample-ethnicwear/scorecard.md)
- On Swecha demo, Chronos‑2 led on both holding and stockout costs, and its nominal 80% band covered 80.8% of weekly targets. [Swecha demo scorecard](swecha-demo/scorecard.md)

## Replenishment replay

Each model sees the same training history within each origin. The foundation models use sales history and share the production stockout preprocessing. Chronos‑2 runs without cross-learning for this target-only comparison. Forecast metrics use the snapshot's weekly sales targets, which can include zero-filled weeks without sales records. The scorecards cover validation origins. The short-protocol test origins remain reserved for a later evaluation.

The example uses a one-week supplier lead time, zero opening stock, an empty purchase pipeline, one cost unit per unit-week of ending inventory, and nine cost units per missed unit. Each model uses the same weekly ordering rule. It targets median demand before the delivery week plus P90 in the delivery week, then orders the difference against on-hand stock plus open orders. The replay counts sales misses, inventory held, and the corresponding costs.

The replay uses recorded sales as the scenario demand path and requires a full set of observed weeks for each SKU-origin. Historical stockouts can hide demand in those sales. Overlapping origins are independent replays. Zero opening stock creates a common shortage exposure before the first deliveries. The reported costs apply to the hypothetical scenario. Swecha demo data provenance is unconfirmed, and the ethnicwear snapshot lacks stock availability. M5 is a US retail dataset.

## Reproduce

From `backend/ml` on Windows, with the locked ML environment and local benchmark snapshots available, install the pinned benchmark dependency and run the CLI. Each scorecard records its exact command. The CLI writes both `scorecard.md` and `results.json`.

```powershell
uv pip install --python .venv/Scripts/python.exe -r benchmarks/requirements-timestral.txt
uv run --locked --no-sync python -X utf8 -m benchmarks.harness.run --dataset swecha-demo --split validation --models chronos2,timestral28,timestral209,ma4 --max-validation-origins 5 --holding-cost 1 --stockout-cost 9 --lead-time-weeks 1 --opening-stock 0 --out ../../output/week-1-swecha
```

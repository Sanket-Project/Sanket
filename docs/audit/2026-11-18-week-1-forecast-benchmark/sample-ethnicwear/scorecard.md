# sample-ethnicwear — short protocol, validation split

Horizon 4 weeks. Origins: 2026-08-10, 2026-08-24.
Dataset: 480 series, 20 weeks, sha256 `f6e2619cdc49`. tenant export, industry=fashion
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --split validation --models chronos2,timestral28,timestral209,ma4 --holding-cost 1 --stockout-cost 9 --lead-time-weeks 1 --opening-stock 0 --dataset sample-ethnicwear --horizon 4 --step 2 --min-train 8 --n-test 2 --max-validation-origins 2 --out ../../docs/audit/2026-11-18-week-1-forecast-benchmark/sample-ethnicwear`

## Same SKU-weeks for every model (3840 points)

| Model | WAPE % | MASE | Bias % | Pinball P10 | Pinball P50 | Pinball P90 | 80% band holds % | At or below P90 % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chronos2 | 14.6 | 0.919 | -2.1 | 0.25 | 0.58 | 0.30 | 91.9 | 95.9 | 61.8 | — | 480 | 3840 |
| timestral28 | 14.3 | 0.947 | -0.4 | 0.24 | 0.57 | 0.25 | 88.4 | 94.0 | 51.2 | — | 480 | 3840 |
| timestral209 | 14.2 | 0.920 | -0.4 | 0.23 | 0.57 | 0.25 | 88.0 | 93.9 | 49.5 | — | 480 | 3840 |
| ma4 | 14.3 | 1.035 | -0.3 | — | 0.57 | — | — | — | — | — | 480 | 3840 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P10 | Pinball P50 | Pinball P90 | 80% band holds % | At or below P90 % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chronos2 | 14.6 | 0.919 | -2.1 | 0.25 | 0.58 | 0.30 | 91.9 | 95.9 | 61.8 | — | 480 | 3840 |
| timestral28 | 14.3 | 0.947 | -0.4 | 0.24 | 0.57 | 0.25 | 88.4 | 94.0 | 51.2 | — | 480 | 3840 |
| timestral209 | 14.2 | 0.920 | -0.4 | 0.23 | 0.57 | 0.25 | 88.0 | 93.9 | 49.5 | — | 480 | 3840 |
| ma4 | 14.3 | 1.035 | -0.3 | — | 0.57 | — | — | — | — | — | 480 | 3840 |

## Simulated replenishment costs on observed sales

Lead time 1 week(s), opening stock 0 units per SKU, holding cost 1 per unit-week, stockout cost 9 per missed unit.

The weekly order target uses P50 until delivery and P90 for the delivery week. Each SKU-origin starts with an empty pipeline. Overlapping origins are independent scenarios. Costs use the supplied scenario units. Observed sales can understate demand during historical stockouts.

| Model | SKU-origin windows | Excluded windows | Lost units | Fill rate % | Holding cost | Stockout cost | Total cost | Cost per SKU-week |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chronos2 | 840 | 120 | 7822.00 | 74.40 | 16717.00 | 70398.00 | 87115.00 | 25.93 |
| timestral28 | 840 | 120 | 7850.00 | 74.31 | 15055.00 | 70650.00 | 85705.00 | 25.51 |
| timestral209 | 840 | 120 | 7860.00 | 74.28 | 14867.00 | 70740.00 | 85607.00 | 25.48 |
| ma4 | Needs a P90 forecast | — | | | | | | |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 |
| --- | --- | --- |
| chronos2 | 14.7 / 86.6 | 14.6 / 93.7 |
| timestral28 | 14.3 / 84.5 | 14.3 / 89.7 |
| timestral209 | 14.0 / 82.6 | 14.3 / 89.8 |
| ma4 | 14.1 / — | 14.4 / — |
| *points* | 960 | 2880 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| chronos2 | 14.7 / 90.4 | 14.9 / 89.7 | 11.8 / 95.7 |
| timestral28 | 14.4 / 86.6 | 14.2 / 85.3 | 12.9 / 93.2 |
| timestral209 | 14.3 / 84.5 | 14.1 / 84.3 | 13.0 / 95.3 |
| ma4 | 14.0 / — | 14.2 / — | 19.8 / — |
| *points* | 1280 | 1280 | 1280 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | intermittent | smooth |
| --- | --- | --- |
| chronos2 | — / 100.0 | 14.6 / 90.8 |
| timestral28 | — / 99.6 | 14.2 / 86.8 |
| timestral209 | — / 100.0 | 14.1 / 86.3 |
| ma4 | — / — | 13.9 / — |
| *points* | 480 | 3360 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | <26w |
| --- | --- |
| chronos2 | 14.6 / 91.9 |
| timestral28 | 14.3 / 88.4 |
| timestral209 | 14.2 / 88.0 |
| ma4 | 14.3 / — |
| *points* | 3840 |

## Notes

- `chronos2`: amazon/chronos-2, direct quantiles, cross-learning=False, context 104w (32.6s)
- `timestral28`: mistralai/Timestral-28M@49b26409ac87b5935539a5d8ffe7f397b720db47, target-only CPU quantiles, context 104w, batch size 32 (9.3s)
- `timestral209`: mistralai/Timestral-209M@9874d252ab0aae16f7f7c999f98f98d6ad7d8365, target-only CPU quantiles, context 104w, batch size 32 (49.4s)
- `ma4`: mean of the last 4 weeks (1.2s)
- MASE uses each origin's training scale (lag 52 with 104+ weeks, otherwise lag 1). Errors with undefined scale are excluded before averaging by SKU.
- Point-only baselines have no band, so band columns are empty.

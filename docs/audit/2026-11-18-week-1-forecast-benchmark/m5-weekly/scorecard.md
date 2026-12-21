# m5-weekly — short protocol, validation split

Horizon 13 weeks. Origins: 2015-08-31, 2015-09-28.
Dataset: 2000 series, 277 weeks, sha256 `887480301bfb`. M5 item-store series, Monday weeks, seeded sample n=2000 seed=25102026
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --split validation --models chronos2,timestral28,timestral209,ma4 --holding-cost 1 --stockout-cost 9 --lead-time-weeks 1 --opening-stock 0 --dataset m5-weekly --max-validation-origins 2 --out ../../docs/audit/2026-11-18-week-1-forecast-benchmark/m5-weekly`

## Same SKU-weeks for every model (51831 points)

| Model | WAPE % | MASE | Bias % | Pinball P10 | Pinball P50 | Pinball P90 | 80% band holds % | At or below P90 % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chronos2 | 55.0 | 0.892 | -10.2 | 0.74 | 2.23 | 1.37 | 75.3 | 88.0 | 162.0 | — | 1995 | 51831 |
| timestral28 | 54.7 | 0.865 | -7.3 | 0.73 | 2.22 | 1.35 | 81.8 | 89.6 | 177.2 | — | 1995 | 51831 |
| timestral209 | 54.5 | 0.859 | -7.0 | 0.73 | 2.21 | 1.32 | 82.3 | 89.6 | 172.4 | — | 1995 | 51831 |
| ma4 | 62.1 | 0.943 | 7.6 | — | 2.52 | — | — | — | — | — | 1995 | 51831 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P10 | Pinball P50 | Pinball P90 | 80% band holds % | At or below P90 % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chronos2 | 55.0 | 0.892 | -10.2 | 0.74 | 2.23 | 1.37 | 75.3 | 88.0 | 162.0 | — | 1995 | 51831 |
| timestral28 | 54.7 | 0.865 | -7.3 | 0.73 | 2.22 | 1.35 | 81.8 | 89.6 | 177.2 | — | 1995 | 51831 |
| timestral209 | 54.5 | 0.859 | -7.0 | 0.73 | 2.21 | 1.32 | 82.3 | 89.6 | 172.4 | — | 1995 | 51831 |
| ma4 | 62.1 | 0.944 | 7.6 | — | 2.51 | — | — | — | — | — | 1995 | 51870 |

## Simulated replenishment costs on observed sales

Lead time 1 week(s), opening stock 0 units per SKU, holding cost 1 per unit-week, stockout cost 9 per missed unit.

The weekly order target uses P50 until delivery and P90 for the delivery week. Each SKU-origin starts with an empty pipeline. Overlapping origins are independent scenarios. Costs use the supplied scenario units. Observed sales can understate demand during historical stockouts.

| Model | SKU-origin windows | Excluded windows | Lost units | Fill rate % | Holding cost | Stockout cost | Total cost | Cost per SKU-week |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chronos2 | 3987 | 0 | 83684.00 | 80.09 | 489557.00 | 753156.00 | 1242713.00 | 23.98 |
| timestral28 | 3987 | 0 | 77486.00 | 81.56 | 530955.00 | 697374.00 | 1228329.00 | 23.70 |
| timestral209 | 3987 | 0 | 77388.00 | 81.58 | 513656.00 | 696492.00 | 1210148.00 | 23.35 |
| ma4 | Needs a P90 forecast | — | | | | | | |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| chronos2 | 38.2 / 76.4 | 46.8 / 77.5 | 55.2 / 75.6 | 64.3 / 73.6 |
| timestral28 | 37.1 / 81.4 | 45.7 / 81.7 | 54.9 / 81.9 | 64.6 / 81.8 |
| timestral209 | 36.9 / 81.5 | 45.6 / 82.5 | 54.7 / 82.6 | 64.4 / 82.0 |
| ma4 | 40.7 / — | 49.2 / — | 61.9 / — | 75.8 / — |
| *points* | 3987 | 11961 | 15948 | 19935 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| chronos2 | 49.6 / 77.4 | 66.5 / 75.1 | 89.4 / 73.4 |
| timestral28 | 49.8 / 81.7 | 63.9 / 80.0 | 87.6 / 83.6 |
| timestral209 | 49.5 / 81.6 | 64.5 / 80.8 | 87.3 / 84.4 |
| ma4 | 57.7 / — | 70.1 / — | 92.4 / — |
| *points* | 17290 | 17264 | 17277 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | erratic | intermittent | lumpy | smooth |
| --- | --- | --- | --- | --- |
| chronos2 | 62.7 / 74.8 | 67.4 / 74.1 | 70.2 / 74.5 | 43.6 / 77.3 |
| timestral28 | 62.3 / 81.9 | 66.9 / 82.3 | 66.9 / 82.3 | 44.1 / 80.8 |
| timestral209 | 61.7 / 81.3 | 66.8 / 83.2 | 66.8 / 84.5 | 44.1 / 80.3 |
| ma4 | 73.6 / — | 74.8 / — | 74.7 / — | 49.0 / — |
| *points* | 9425 | 14014 | 12428 | 15964 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 104w+ | 26-104w | <26w |
| --- | --- | --- | --- |
| chronos2 | 54.4 / 75.1 | 58.4 / 76.4 | 66.9 / 78.8 |
| timestral28 | 54.3 / 81.8 | 57.0 / 82.2 | 63.6 / 75.9 |
| timestral209 | 54.0 / 82.3 | 57.3 / 82.3 | 63.5 / 78.5 |
| ma4 | 62.2 / — | 60.8 / — | 68.7 / — |
| *points* | 43004 | 8242 | 585 |

## Notes

- `chronos2`: amazon/chronos-2, direct quantiles, cross-learning=False, context 104w (129.5s)
- `timestral28`: mistralai/Timestral-28M@49b26409ac87b5935539a5d8ffe7f397b720db47, target-only CPU quantiles, context 104w, batch size 32 (66.2s)
- `timestral209`: mistralai/Timestral-209M@9874d252ab0aae16f7f7c999f98f98d6ad7d8365, target-only CPU quantiles, context 104w, batch size 32 (236.9s)
- `ma4`: mean of the last 4 weeks (2.5s)
- `chronos2` left out {'insufficient_history': 10} (series × origins)
- `timestral28` left out {'insufficient_history': 10} (series × origins)
- `timestral209` left out {'insufficient_history': 10} (series × origins)
- `ma4` left out {'insufficient_history': 7} (series × origins)
- MASE uses each origin's training scale (lag 52 with 104+ weeks, otherwise lag 1). Errors with undefined scale are excluded before averaging by SKU.
- Point-only baselines have no band, so band columns are empty.

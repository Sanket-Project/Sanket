# swecha-demo — short protocol, validation split

Horizon 13 weeks. Origins: 2025-11-17, 2025-12-15, 2026-01-12, 2026-02-09, 2026-03-09.
Dataset: 36 series, 105 weeks, sha256 `39a560cc653d`. tenant export, fashion; real vs generated unconfirmed
Code: `2a618dc3a9` (uncommitted changes present).

Command: `python -X utf8 -m benchmarks.harness.run --split validation --models chronos2,timestral28,timestral209,ma4 --holding-cost 1 --stockout-cost 9 --lead-time-weeks 1 --opening-stock 0 --dataset swecha-demo --max-validation-origins 5 --out ../../docs/audit/2026-11-18-week-1-forecast-benchmark/swecha-demo`

## Same SKU-weeks for every model (2340 points)

| Model | WAPE % | MASE | Bias % | Pinball P10 | Pinball P50 | Pinball P90 | 80% band holds % | At or below P90 % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chronos2 | 20.6 | 0.983 | 0.6 | 1.55 | 3.84 | 1.89 | 80.8 | 93.5 | 69.4 | — | 36 | 2340 |
| timestral28 | 22.4 | 1.054 | -0.3 | 1.65 | 4.16 | 2.05 | 82.8 | 92.1 | 74.0 | — | 36 | 2340 |
| timestral209 | 23.1 | 1.085 | -0.2 | 1.70 | 4.30 | 2.13 | 82.5 | 92.0 | 75.4 | — | 36 | 2340 |
| ma4 | 27.0 | 1.266 | -1.7 | — | 5.02 | — | — | — | — | — | 36 | 2340 |

## Each model on everything it could forecast

| Model | WAPE % | MASE | Bias % | Pinball P10 | Pinball P50 | Pinball P90 | 80% band holds % | At or below P90 % | Band width % | FVA vs seasonal naive | Series | Points |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chronos2 | 20.6 | 0.983 | 0.6 | 1.55 | 3.84 | 1.89 | 80.8 | 93.5 | 69.4 | — | 36 | 2340 |
| timestral28 | 22.4 | 1.054 | -0.3 | 1.65 | 4.16 | 2.05 | 82.8 | 92.1 | 74.0 | — | 36 | 2340 |
| timestral209 | 23.1 | 1.085 | -0.2 | 1.70 | 4.30 | 2.13 | 82.5 | 92.0 | 75.4 | — | 36 | 2340 |
| ma4 | 27.0 | 1.266 | -1.7 | — | 5.02 | — | — | — | — | — | 36 | 2340 |

## Simulated replenishment costs on observed sales

Lead time 1 week(s), opening stock 0 units per SKU, holding cost 1 per unit-week, stockout cost 9 per missed unit.

The weekly order target uses P50 until delivery and P90 for the delivery week. Each SKU-origin starts with an empty pipeline. Overlapping origins are independent scenarios. Costs use the supplied scenario units. Observed sales can understate demand during historical stockouts.

| Model | SKU-origin windows | Excluded windows | Lost units | Fill rate % | Holding cost | Stockout cost | Total cost | Cost per SKU-week |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| chronos2 | 180 | 0 | 9101.00 | 89.55 | 44831.00 | 81909.00 | 126740.00 | 54.16 |
| timestral28 | 180 | 0 | 9856.00 | 88.68 | 45170.00 | 88704.00 | 133874.00 | 57.21 |
| timestral209 | 180 | 0 | 10138.00 | 88.36 | 46275.00 | 91242.00 | 137517.00 | 58.77 |
| ma4 | Needs a P90 forecast | — | | | | | | |

### By weeks ahead (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 1 | 2-4 | 5-8 | 9-13 |
| --- | --- | --- | --- | --- |
| chronos2 | 15.9 / 83.3 | 19.5 / 80.6 | 21.4 / 80.8 | 21.5 / 80.4 |
| timestral28 | 15.8 / 85.0 | 19.8 / 81.3 | 23.1 / 82.9 | 24.5 / 83.1 |
| timestral209 | 16.2 / 85.0 | 20.2 / 82.2 | 23.8 / 82.5 | 25.6 / 82.1 |
| ma4 | 18.4 / — | 23.0 / — | 28.0 / — | 30.0 / — |
| *points* | 180 | 540 | 720 | 900 |

### By velocity (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | fast | medium | slow |
| --- | --- | --- | --- |
| chronos2 | 19.3 / 79.1 | 19.2 / 82.8 | 27.7 / 80.5 |
| timestral28 | 21.7 / 78.1 | 20.1 / 83.7 | 29.1 / 86.5 |
| timestral209 | 22.6 / 77.1 | 20.7 / 84.0 | 29.6 / 86.4 |
| ma4 | 26.4 / — | 22.5 / — | 37.6 / — |
| *points* | 780 | 780 | 780 |

### By sb_class (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | smooth |
| --- | --- |
| chronos2 | 20.6 / 80.8 |
| timestral28 | 22.4 / 82.8 |
| timestral209 | 23.1 / 82.5 |
| ma4 | 27.0 / — |
| *points* | 2340 |

### By history (WAPE % / 80% band holds %, shared SKU-weeks)

| Model | 26-104w |
| --- | --- |
| chronos2 | 20.6 / 80.8 |
| timestral28 | 22.4 / 82.8 |
| timestral209 | 23.1 / 82.5 |
| ma4 | 27.0 / — |
| *points* | 2340 |

## Notes

- `chronos2`: amazon/chronos-2, direct quantiles, cross-learning=False, context 104w (16.6s)
- `timestral28`: mistralai/Timestral-28M@49b26409ac87b5935539a5d8ffe7f397b720db47, target-only CPU quantiles, context 104w, batch size 32 (4.5s)
- `timestral209`: mistralai/Timestral-209M@9874d252ab0aae16f7f7c999f98f98d6ad7d8365, target-only CPU quantiles, context 104w, batch size 32 (22.9s)
- `ma4`: mean of the last 4 weeks (0.3s)
- MASE uses each origin's training scale (lag 52 with 104+ weeks, otherwise lag 1). Errors with undefined scale are excluded before averaging by SKU.
- Point-only baselines have no band, so band columns are empty.

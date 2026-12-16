# Shootout summary (test split)

## swecha-demo

Origins 2026-06-08, 2026-07-06, 2026-08-03; horizon 13 weeks; 1,404 SKU-weeks over 36 SKUs. 13-week mean (naive) WAPE 22.6%.

| Model | WAPE % | QL | QL vs ref (95% CI) | ΔWAPE pts (95% CI) | P10–P90 holds % | Bias % | CPU s | × ref | Peak RAM GB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Chronos-2 (served, cross-learning) | 17.80 | 6.476 | — | — | 79.1 | -0.9 | 3.5 | 1.00 | 0.95 |
| Chronos-2 (per-SKU) | 18.04 | 6.522 | 1.007 (0.981–1.032) | +0.24 (-0.31 to +0.74) | 81.3 | -3.5 | 2.6 | 0.74 | 0.95 |
| Timestral-209M | 18.02 | 6.544 | 1.010 (0.983–1.041) | +0.22 (-0.35 to +0.81) | 83.3 | -3.2 | 4.6 | 1.31 | 1.96 |
| Timestral-28M | 18.20 | 6.611 | 1.021 (0.994–1.049) | +0.40 (-0.14 to +0.99) | 82.3 | -3.9 | 1.0 | 0.29 | 0.51 |
| Granite PatchTST-FM-r2 | 18.10 | 6.577 | 1.016 (0.980–1.050) | +0.30 (-0.46 to +0.99) | 79.5 | -4.3 | 28.9 | 8.26 | 2.75 |
| Simons-297M | 18.83 | 6.868 | 1.060 (1.025–1.093) | +1.03 (+0.44 to +1.60) | 84.4 | -2.8 | 15.6 | 4.46 | 2.67 |

## sample-ethnicwear

Origins 2026-09-21, 2026-10-05; horizon 4 weeks; 3,840 SKU-weeks over 480 SKUs. 13-week mean (naive) WAPE 13.3%.

| Model | WAPE % | QL | QL vs ref (95% CI) | ΔWAPE pts (95% CI) | P10–P90 holds % | Bias % | CPU s | × ref | Peak RAM GB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Chronos-2 (served, cross-learning) | 12.95 | 0.923 | — | — | 86.7 | -0.3 | 8.7 | 1.00 | 0.99 |
| Chronos-2 (per-SKU) | 13.53 | 0.984 | 1.066 (1.056–1.077) | +0.58 (+0.43 to +0.72) | 90.8 | -0.6 | 8.8 | 1.01 | 0.99 |
| Timestral-209M | 13.07 | 0.925 | 1.002 (0.992–1.013) | +0.12 (-0.02 to +0.26) | 87.2 | +0.5 | 21.8 | 2.51 | 1.96 |
| Timestral-28M | 13.22 | 0.937 | 1.015 (1.004–1.027) | +0.27 (+0.11 to +0.43) | 84.5 | +0.5 | 4.2 | 0.48 | 0.51 |
| Granite PatchTST-FM-r2 | 12.96 | 0.910 | 0.986 (0.974–0.999) | +0.00 (-0.17 to +0.19) | 79.2 | -0.3 | 182.2 | 20.94 | 3.31 |
| Simons-297M | 12.95 | 0.912 | 0.988 (0.976–0.999) | -0.00 (-0.18 to +0.17) | 95.9 | +0.4 | 49.2 | 5.66 | 2.67 |

## m5-weekly

Origins 2015-12-28, 2016-01-25, 2016-02-22; horizon 13 weeks; 77,935 SKU-weeks over 1,999 SKUs. 13-week mean (naive) WAPE 52.1%.

| Model | WAPE % | QL | QL vs ref (95% CI) | ΔWAPE pts (95% CI) | P10–P90 holds % | Bias % | CPU s | × ref | Peak RAM GB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Chronos-2 (served, cross-learning) | 49.20 | 4.334 | — | — | 73.4 | -14.9 | 135.1 | 1.00 | 1.34 |
| Chronos-2 (per-SKU) | 50.12 | 4.429 | 1.022 (1.010–1.034) | +0.92 (+0.12 to +1.64) | 74.8 | -15.2 | 134.5 | 1.00 | 1.34 |
| Timestral-209M | 49.01 | 4.302 | 0.993 (0.983–1.004) | -0.18 (-0.75 to +0.37) | 82.0 | -15.9 | 293.8 | 2.17 | 2.03 |
| Timestral-28M | 48.90 | 4.294 | 0.991 (0.981–1.001) | -0.30 (-0.89 to +0.30) | 82.1 | -15.8 | 47.8 | 0.35 | 0.72 |
| Granite PatchTST-FM-r2 | 49.37 | 4.365 | 1.007 (0.993–1.022) | +0.17 (-0.53 to +0.85) | 76.1 | -16.4 | 1520.6 | 11.26 | 3.76 |
| Simons-297M | 48.42 | 4.237 | 0.978 (0.966–0.989) | -0.78 (-1.36 to -0.14) | 88.5 | -15.6 | 582.6 | 4.31 | 2.73 |

## synthetic-verticals

Origins 2026-06-08, 2026-07-06, 2026-08-03; horizon 13 weeks; 7,800 SKU-weeks over 200 SKUs. 13-week mean (naive) WAPE 54.0%.

| Model | WAPE % | QL | QL vs ref (95% CI) | ΔWAPE pts (95% CI) | P10–P90 holds % | Bias % | CPU s | × ref | Peak RAM GB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Chronos-2 (served, cross-learning) | 36.21 | 6.349 | — | — | 73.5 | -9.1 | 19.3 | 1.00 | 1.07 |
| Chronos-2 (per-SKU) | 37.25 | 6.494 | 1.023 (0.993–1.051) | +1.05 (-0.13 to +2.09) | 77.5 | -10.5 | 13.6 | 0.70 | 1.07 |
| Timestral-209M | 36.09 | 6.341 | 0.999 (0.973–1.021) | -0.12 (-1.23 to +0.73) | 86.4 | -11.3 | 30.0 | 1.55 | 1.96 |
| Timestral-28M | 36.55 | 6.416 | 1.011 (0.984–1.033) | +0.34 (-0.80 to +1.23) | 85.1 | -11.1 | 5.1 | 0.26 | 0.51 |
| Granite PatchTST-FM-r2 | 37.02 | 6.390 | 1.006 (0.989–1.023) | +0.81 (+0.07 to +1.53) | 81.6 | -11.2 | 155.4 | 8.05 | 3.46 |
| Simons-297M | 37.46 | 6.593 | 1.038 (1.004–1.072) | +1.25 (-0.11 to +2.46) | 88.9 | -12.2 | 57.7 | 2.99 | 2.67 |

## Overall across 4 datasets

QL ratio is the geometric mean of per-dataset ratios to the served Chronos-2. A significant win or loss is a dataset whose 95% CI for the QL ratio excludes 1.

| Model | Geo-mean QL ratio | Significant QL wins / losses | Median CPU × ref | Max peak RAM GB |
|---|---:|---:|---:|---:|
| Chronos-2 (served, cross-learning) | 1.000 | 0 / 0 | 1.00 | 1.34 |
| Chronos-2 (per-SKU) | 1.029 | 0 / 2 | 0.87 | 1.34 |
| Timestral-209M | 1.001 | 0 / 0 | 1.86 | 2.03 |
| Timestral-28M | 1.009 | 0 / 1 | 0.32 | 0.72 |
| Granite PatchTST-FM-r2 | 1.004 | 1 / 0 | 9.76 | 3.76 |
| Simons-297M | 1.016 | 2 / 2 | 4.38 | 2.73 |

## Decision rule (frozen datasets: swecha-demo, sample-ethnicwear, m5-weekly)

Replace the served Chronos-2 only if a challenger has lower QL on at least two datasets, WAPE at most 0.5 points higher on each, 75–90% P10–P90 coverage on each, and at most 2× its CPU time on each. A tie keeps Chronos-2.

| Challenger | QL wins | WAPE ≤ +0.5 on each | Coverage 75–90 on each | CPU ≤ 2× on each | Passes |
|---|---:|---|---|---|---|
| Chronos-2 (per-SKU) | 0 of 3 | **no** | **no** | yes | no |
| Timestral-209M | 1 of 3 | yes | yes | **no** | no |
| Timestral-28M | 1 of 3 | yes | yes | yes | no |
| Granite PatchTST-FM-r2 | 1 of 3 | yes | yes | **no** | no |
| Simons-297M | 2 of 3 | **no** | **no** | **no** | no |

## Synthetic panel by vertical (WAPE %; QL ratio vs served Chronos-2 in brackets)

| Model | agro | apparel | electronics | hardware | pharma |
|---|---:|---:|---:|---:|---:|
| Chronos-2 (served, cross-learning) | 40.0 (1.00) | 33.4 (1.00) | 42.4 (1.00) | 103.8 (1.00) | 21.4 (1.00) |
| Chronos-2 (per-SKU) | 43.5 (1.09) | 36.5 (1.09) | 40.7 (0.95) | 103.8 (0.98) | 20.8 (0.98) |
| Timestral-209M | 42.4 (1.08) | 34.4 (1.03) | 39.2 (0.93) | 104.1 (0.98) | 20.9 (0.98) |
| Timestral-28M | 43.5 (1.11) | 35.0 (1.05) | 39.5 (0.93) | 104.7 (0.99) | 21.0 (0.98) |
| Granite PatchTST-FM-r2 | 43.4 (1.05) | 35.5 (1.04) | 41.0 (0.96) | 102.8 (0.96) | 21.3 (1.00) |
| Simons-297M | 46.7 (1.24) | 36.7 (1.08) | 39.4 (0.94) | 103.8 (0.98) | 20.7 (0.98) |

## Synthetic panel by demand class (WAPE %; QL ratio vs served Chronos-2 in brackets)

| Model | erratic | intermittent | lumpy | smooth |
|---|---:|---:|---:|---:|
| Chronos-2 (served, cross-learning) | 44.4 (1.00) | 44.4 (1.00) | 72.9 (1.00) | 30.8 (1.00) |
| Chronos-2 (per-SKU) | 44.6 (0.93) | 47.2 (1.06) | 74.9 (1.01) | 31.6 (1.03) |
| Timestral-209M | 41.1 (0.91) | 45.4 (1.04) | 75.2 (1.01) | 30.4 (0.99) |
| Timestral-28M | 41.6 (0.92) | 47.1 (1.08) | 75.4 (1.02) | 30.8 (1.00) |
| Granite PatchTST-FM-r2 | 41.8 (0.90) | 45.8 (1.01) | 75.7 (1.00) | 31.5 (1.01) |
| Simons-297M | 41.3 (0.89) | 50.8 (1.19) | 75.6 (1.04) | 31.5 (1.02) |

## M5 by demand class (WAPE %; QL ratio vs served Chronos-2 in brackets)

| Model | erratic | intermittent | lumpy | smooth |
|---|---:|---:|---:|---:|
| Chronos-2 (served, cross-learning) | 50.3 (1.00) | 62.0 (1.00) | 64.5 (1.00) | 40.7 (1.00) |
| Chronos-2 (per-SKU) | 51.8 (1.03) | 60.8 (0.99) | 66.0 (1.03) | 41.8 (1.03) |
| Timestral-209M | 49.6 (0.98) | 60.7 (0.99) | 65.1 (1.01) | 41.0 (1.00) |
| Timestral-28M | 49.7 (0.98) | 60.9 (0.98) | 64.7 (1.00) | 40.7 (0.99) |
| Granite PatchTST-FM-r2 | 50.3 (1.00) | 58.6 (0.96) | 66.8 (1.05) | 41.5 (1.01) |
| Simons-297M | 49.4 (0.98) | 60.1 (0.96) | 63.1 (0.98) | 40.6 (0.99) |

## Synthetic panel by history length (WAPE %; QL ratio vs served Chronos-2 in brackets)

| Model | 104w+ | 26-104w | <26w |
|---|---:|---:|---:|
| Chronos-2 (served, cross-learning) | 34.3 (1.00) | 52.9 (1.00) | 58.2 (1.00) |
| Chronos-2 (per-SKU) | 36.2 (1.05) | 43.9 (0.85) | 62.9 (1.07) |
| Timestral-209M | 35.2 (1.03) | 41.0 (0.81) | 59.2 (0.94) |
| Timestral-28M | 35.7 (1.04) | 42.1 (0.83) | 58.0 (0.92) |
| Granite PatchTST-FM-r2 | 35.7 (1.02) | 49.0 (0.91) | 53.7 (0.92) |
| Simons-297M | 36.7 (1.07) | 41.4 (0.82) | 59.4 (0.98) |


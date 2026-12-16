# Shootout summary (validation split)

## swecha-demo

Origins 2025-11-17, 2025-12-15, 2026-01-12, 2026-02-09, 2026-03-09; horizon 13 weeks; 2,340 SKU-weeks over 36 SKUs. 13-week mean (naive) WAPE 28.0%.

| Model | WAPE % | QL | QL vs ref (95% CI) | ΔWAPE pts (95% CI) | P10–P90 holds % | Bias % | CPU s | × ref | Peak RAM GB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Chronos-2 (served, cross-learning) | 20.35 | 7.157 | — | — | 82.3 | +0.8 | 3.9 | 1.00 | 0.95 |
| Chronos-2 (per-SKU) | 20.61 | 7.270 | 1.016 (0.988–1.044) | +0.26 (-0.52 to +1.00) | 80.8 | +0.6 | 3.2 | 0.82 | 0.95 |
| Timestral-209M | 23.11 | 8.132 | 1.136 (1.085–1.184) | +2.76 (+1.49 to +3.99) | 82.5 | -0.2 | 6.2 | 1.59 | 1.96 |
| Timestral-28M | 22.37 | 7.860 | 1.098 (1.061–1.133) | +2.02 (+1.06 to +2.92) | 82.8 | -0.3 | 1.8 | 0.46 | 0.51 |
| Granite PatchTST-FM-r2 | 21.18 | 7.465 | 1.043 (0.993–1.094) | +0.83 (-0.38 to +1.94) | 78.7 | -0.5 | 43.2 | 11.08 | 2.79 |
| Simons-297M | 23.37 | 8.227 | 1.149 (1.084–1.208) | +3.02 (+1.43 to +4.48) | 82.3 | -2.5 | 23.6 | 6.05 | 2.67 |

## sample-ethnicwear

Origins 2026-08-10, 2026-08-24; horizon 4 weeks; 3,840 SKU-weeks over 480 SKUs. 13-week mean (naive) WAPE 14.6%.

| Model | WAPE % | QL | QL vs ref (95% CI) | ΔWAPE pts (95% CI) | P10–P90 holds % | Bias % | CPU s | × ref | Peak RAM GB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Chronos-2 (served, cross-learning) | 14.23 | 1.093 | — | — | 92.4 | -1.2 | 9.1 | 1.00 | 0.99 |
| Chronos-2 (per-SKU) | 14.60 | 1.134 | 1.037 (1.029–1.045) | +0.36 (+0.26 to +0.48) | 91.9 | -2.1 | 10.0 | 1.10 | 0.99 |
| Timestral-209M | 14.21 | 1.043 | 0.954 (0.943–0.966) | -0.03 (-0.19 to +0.15) | 88.0 | -0.4 | 20.7 | 2.27 | 1.96 |
| Timestral-28M | 14.27 | 1.057 | 0.967 (0.957–0.977) | +0.03 (-0.13 to +0.20) | 88.4 | -0.4 | 3.6 | 0.40 | 0.51 |
| Granite PatchTST-FM-r2 | 14.19 | 1.028 | 0.941 (0.924–0.957) | -0.05 (-0.29 to +0.20) | 86.6 | -0.7 | 171.0 | 18.79 | 3.32 |
| Simons-297M | 13.66 | 1.000 | 0.915 (0.902–0.927) | -0.58 (-0.80 to -0.36) | 95.2 | -0.6 | 45.7 | 5.02 | 2.67 |

## m5-weekly

Origins 2015-08-03, 2015-08-31, 2015-09-28; horizon 13 weeks; 77,714 SKU-weeks over 1,995 SKUs. 13-week mean (naive) WAPE 59.0%.

| Model | WAPE % | QL | QL vs ref (95% CI) | ΔWAPE pts (95% CI) | P10–P90 holds % | Bias % | CPU s | × ref | Peak RAM GB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Chronos-2 (served, cross-learning) | 53.47 | 4.271 | — | — | 74.2 | -9.2 | 132.0 | 1.00 | 1.34 |
| Chronos-2 (per-SKU) | 53.42 | 4.326 | 1.013 (0.999–1.026) | -0.05 (-0.72 to +0.66) | 75.6 | -11.2 | 133.5 | 1.01 | 1.33 |
| Timestral-209M | 52.68 | 4.242 | 0.993 (0.982–1.004) | -0.79 (-1.46 to -0.13) | 82.7 | -8.3 | 362.3 | 2.74 | 2.03 |
| Timestral-28M | 52.77 | 4.257 | 0.997 (0.984–1.009) | -0.70 (-1.43 to +0.03) | 82.2 | -8.6 | 59.4 | 0.45 | 0.71 |
| Granite PatchTST-FM-r2 | 52.38 | 4.201 | 0.983 (0.969–0.997) | -1.09 (-2.02 to -0.18) | 76.6 | -11.5 | 2077.4 | 15.74 | 3.71 |
| Simons-297M | 52.21 | 4.188 | 0.981 (0.969–0.992) | -1.26 (-2.08 to -0.50) | 89.1 | -8.4 | 877.9 | 6.65 | 2.73 |

## synthetic-verticals

Origins 2025-10-20, 2025-11-17, 2025-12-15, 2026-01-12, 2026-02-09, 2026-03-09; horizon 13 weeks; 15,106 SKU-weeks over 199 SKUs. 13-week mean (naive) WAPE 52.2%.

| Model | WAPE % | QL | QL vs ref (95% CI) | ΔWAPE pts (95% CI) | P10–P90 holds % | Bias % | CPU s | × ref | Peak RAM GB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Chronos-2 (served, cross-learning) | 37.76 | 6.012 | — | — | 75.3 | -9.5 | 31.3 | 1.00 | 1.07 |
| Chronos-2 (per-SKU) | 38.47 | 6.148 | 1.023 (1.006–1.038) | +0.71 (+0.03 to +1.36) | 80.4 | -9.2 | 27.4 | 0.88 | 1.07 |
| Timestral-209M | 38.04 | 6.080 | 1.011 (0.997–1.025) | +0.28 (-0.41 to +0.89) | 86.1 | -8.7 | 58.4 | 1.87 | 1.96 |
| Timestral-28M | 37.90 | 6.078 | 1.011 (0.996–1.026) | +0.14 (-0.58 to +0.78) | 86.5 | -8.9 | 9.3 | 0.30 | 0.51 |
| Granite PatchTST-FM-r2 | 38.61 | 6.120 | 1.018 (1.001–1.038) | +0.85 (+0.16 to +1.62) | 81.1 | -10.3 | 296.7 | 9.48 | 3.45 |
| Simons-297M | 38.38 | 6.193 | 1.030 (1.014–1.046) | +0.62 (-0.10 to +1.21) | 89.9 | -9.2 | 113.4 | 3.62 | 2.67 |

## Overall across 4 datasets

QL ratio is the geometric mean of per-dataset ratios to the served Chronos-2. A significant win or loss is a dataset whose 95% CI for the QL ratio excludes 1.

| Model | Geo-mean QL ratio | Significant QL wins / losses | Median CPU × ref | Max peak RAM GB |
|---|---:|---:|---:|---:|
| Chronos-2 (served, cross-learning) | 1.000 | 0 / 0 | 1.00 | 1.34 |
| Chronos-2 (per-SKU) | 1.022 | 0 / 2 | 0.94 | 1.33 |
| Timestral-209M | 1.021 | 1 / 1 | 2.07 | 2.03 |
| Timestral-28M | 1.017 | 1 / 1 | 0.42 | 0.71 |
| Granite PatchTST-FM-r2 | 0.996 | 2 / 1 | 13.41 | 3.71 |
| Simons-297M | 1.015 | 2 / 2 | 5.54 | 2.73 |

## Decision rule (frozen datasets: swecha-demo, sample-ethnicwear, m5-weekly)

Replace the served Chronos-2 only if a challenger has lower QL on at least two datasets, WAPE at most 0.5 points higher on each, 75–90% P10–P90 coverage on each, and at most 2× its CPU time on each. A tie keeps Chronos-2.

| Challenger | QL wins | WAPE ≤ +0.5 on each | Coverage 75–90 on each | CPU ≤ 2× on each | Passes |
|---|---:|---|---|---|---|
| Chronos-2 (per-SKU) | 0 of 3 | yes | **no** | yes | no |
| Timestral-209M | 2 of 3 | **no** | yes | **no** | no |
| Timestral-28M | 2 of 3 | **no** | yes | yes | no |
| Granite PatchTST-FM-r2 | 2 of 3 | **no** | yes | **no** | no |
| Simons-297M | 2 of 3 | **no** | **no** | **no** | no |

## Synthetic panel by vertical (WAPE %; QL ratio vs served Chronos-2 in brackets)

| Model | agro | apparel | electronics | hardware | pharma |
|---|---:|---:|---:|---:|---:|
| Chronos-2 (served, cross-learning) | 47.0 (1.00) | 33.7 (1.00) | 43.6 (1.00) | 99.3 (1.00) | 21.3 (1.00) |
| Chronos-2 (per-SKU) | 50.9 (1.11) | 35.9 (1.07) | 41.7 (0.98) | 99.0 (0.99) | 21.8 (1.02) |
| Timestral-209M | 46.7 (1.07) | 34.8 (1.04) | 42.3 (0.98) | 98.8 (0.99) | 21.9 (1.03) |
| Timestral-28M | 49.4 (1.09) | 34.5 (1.04) | 41.9 (0.98) | 98.9 (0.99) | 21.9 (1.03) |
| Granite PatchTST-FM-r2 | 52.8 (1.11) | 34.5 (1.02) | 44.9 (1.02) | 99.1 (0.99) | 21.8 (1.02) |
| Simons-297M | 56.7 (1.53) | 35.2 (1.05) | 41.7 (0.97) | 99.1 (0.99) | 22.0 (1.03) |

## Synthetic panel by demand class (WAPE %; QL ratio vs served Chronos-2 in brackets)

| Model | erratic | intermittent | lumpy | smooth |
|---|---:|---:|---:|---:|
| Chronos-2 (served, cross-learning) | 36.2 (1.00) | 71.0 (1.00) | 93.2 (1.00) | 31.4 (1.00) |
| Chronos-2 (per-SKU) | 39.1 (1.07) | 73.1 (1.02) | 93.4 (0.99) | 32.0 (1.03) |
| Timestral-209M | 37.8 (1.09) | 69.8 (1.01) | 92.9 (0.99) | 31.7 (1.01) |
| Timestral-28M | 34.8 (1.06) | 70.9 (1.00) | 93.5 (1.00) | 31.6 (1.01) |
| Granite PatchTST-FM-r2 | 37.2 (1.03) | 73.5 (1.03) | 93.7 (1.00) | 32.2 (1.02) |
| Simons-297M | 36.2 (1.05) | 74.3 (1.14) | 94.6 (1.02) | 31.9 (1.02) |

## M5 by demand class (WAPE %; QL ratio vs served Chronos-2 in brackets)

| Model | erratic | intermittent | lumpy | smooth |
|---|---:|---:|---:|---:|
| Chronos-2 (served, cross-learning) | 58.8 (1.00) | 65.3 (1.00) | 66.8 (1.00) | 44.0 (1.00) |
| Chronos-2 (per-SKU) | 59.4 (1.03) | 66.0 (1.04) | 68.0 (1.02) | 43.1 (0.99) |
| Timestral-209M | 58.2 (1.00) | 64.9 (0.99) | 64.8 (0.98) | 43.3 (0.99) |
| Timestral-28M | 58.7 (1.01) | 64.9 (1.02) | 65.1 (0.99) | 43.1 (0.98) |
| Granite PatchTST-FM-r2 | 58.4 (0.99) | 64.7 (1.00) | 67.1 (1.00) | 42.0 (0.96) |
| Simons-297M | 58.6 (1.00) | 63.9 (0.97) | 64.9 (0.99) | 42.3 (0.96) |

## Synthetic panel by history length (WAPE %; QL ratio vs served Chronos-2 in brackets)

| Model | 104w+ | 26-104w | <26w |
|---|---:|---:|---:|
| Chronos-2 (served, cross-learning) | 35.1 (1.00) | 41.1 (1.00) | 62.7 (1.00) |
| Chronos-2 (per-SKU) | 36.2 (1.02) | 40.3 (0.99) | 65.1 (1.09) |
| Timestral-209M | 35.6 (1.01) | 40.0 (1.00) | 67.4 (1.05) |
| Timestral-28M | 35.7 (1.01) | 39.7 (1.00) | 64.2 (1.01) |
| Granite PatchTST-FM-r2 | 35.5 (1.01) | 43.2 (1.06) | 65.5 (1.01) |
| Simons-297M | 36.2 (1.04) | 40.2 (1.01) | 63.8 (1.03) |


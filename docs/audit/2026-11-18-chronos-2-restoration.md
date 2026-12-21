# Chronos-2 cleanup and restoration

The approved design keeps amazon/chronos-2 for serving and hybrid forecasts, and keeps point baselines as experimental evaluation controls.

## Execution plan

1. Inventory both ML environments and checkpoint folders. Verify SHA-256 on source backups before edits.
2. Add a regression test for checkpoint selection, registry contents and retired benchmark names. Run it against the old implementation.
3. Remove retired wrappers and integrations. Run the regression, API, hybrid and harness suites.
4. Update the ML lock and verify it. Remove retired packages and checkpoint folders after source verification. Run offline Chronos-2 inference and check both environments.

## Prior state

| Model | Prior role | Cached revision |
| --- | --- | --- |
| Chronos-2 | Serving default and hybrid baseline, retained | 29ec3766d36d6f73f0696f85560a422f50e8498c |
| Chronos-Bolt Small | Evaluation and configurable checkpoint | 772f3d25d38aec6d914c8949dab4462e2d46f5d8 |
| Chronos-T5 Small | Former serving default and configurable checkpoint | a971ba21945c4f1796b17a91fe69214b5f4ad472 |
| Chronos-T5 Large | Configurable checkpoint, cache absent | 0e46c9c7e2e9f74b53db0617fdfcfe42a413e54a |
| T0-Gamma | Offline candidate | fef67abad3eed4f227c7b536a6e8ee4e9ab1080d |
| TiRex-2 FEvBench | Offline candidate | acd6153b8ee2179f38cfd3cc4fd64a3c045a424f |
| TimesFM, Moirai, Lag-Llama | Legacy wrappers, packages and weights absent from inventoried environments | No local revision |
| LightGBM, N-HiTS, DeepAR, TFT | Offline fitted wrappers | Locally fitted |
| Croston, TSB, ETS, ARIMA, seasonal naive, ADIDA | Classical wrappers and offline candidates | Locally fitted or rule-based |

The primary environment had tfc-t0 0.6.1, tirex-2 0.5.0, lightgbm 4.6.0, neuralforecast 3.1.9, statsforecast 2.0.1, darts 0.45.0, mlforecast 1.0.31, pytorch-lightning 2.5.2 and utilsforecast 0.2.16. The secondary environment had lightgbm 4.6.0 and utilsforecast 0.2.16. Chronos Forecasting versions were 2.3.0 and 2.2.2 respectively. The recovery directory contains complete per-environment version inventories and baseline dependency checks.

## Recover source and local dependencies

The byte-for-byte backup of 136 tracked ML files is in %LOCALAPPDATA%\PrismaRecovery\chronos-2-2026-11-18. Each copy matched its working-tree SHA-256 before edits. manifest.json lists relative paths and hashes. The starting Git commit was 2a618dc3a9a1754628247a4bf8ef6c67e87e30ab. Use the backup to recover uncommitted file contents.

From the repository root in PowerShell, set the recovery path and copy the particular file you need. Compare with current work first.

```powershell
$recovery = Join-Path $env:LOCALAPPDATA 'PrismaRecovery\chronos-2-2026-11-18'
$relative = 'backend/ml/pyproject.toml'
Copy-Item -LiteralPath (Join-Path $recovery "files/$relative") -Destination $relative
Get-FileHash -LiteralPath $relative
```

To restore removed packages, install the exact versions listed in removed-.venv.txt or removed-venv.txt after matching the environment. Use the full freeze inventories for dependency reconciliation.

```powershell
uv pip install --python backend/ml/.venv/Scripts/python.exe -r "$recovery/removed-.venv.txt"
uv pip install --python backend/ml/venv/Scripts/python.exe -r "$recovery/removed-venv.txt"
```

To restore a cached model, run snapshot_download with the repo and immutable revision from the table. This requires network access and access to the model repository.

```powershell
backend/ml/.venv/Scripts/python.exe -c "from huggingface_hub import snapshot_download; snapshot_download('amazon/chronos-bolt-small', revision='772f3d25d38aec6d914c8949dab4462e2d46f5d8')"
```

The backup also includes Docker Compose, the ignored local ML run config and editable-package metadata. Their hashes are in local-config-manifest.json and editable-manifest.json. The obsolete prisma-ml 0.1.0 editable metadata and the prior sanket-ml 0.1.0 metadata can be copied back from that manifest if restoring the previous environment.

LightGBM 4.6.0 and SHAP 0.48.0 remain in the primary environment as EconML 0.16.0 dependencies for causal uplift. The secondary environment did not have EconML or another installed package requiring LightGBM.

## Cleanup record

- The primary ML environment removed 25 retired or orphaned distributions and the obsolete prisma-ml editable installation. The secondary environment removed 14 distributions. The two removed-package manifests record the exact pins.
- Four Hugging Face checkpoint directories accounted for 1,728,079,347 bytes of files before removal. Free space on C: increased by 1,728,114,688 bytes during the cache deletion. Chronos-2 and Faster Whisper remained in the cache.
- The general benchmark scorer, calibration, simple comparison rules and Chronos-2 cross-learning benchmarks remain usable. Historical audit scripts referring to retired models require the restored code, packages and checkpoint they name.
- Forecast endpoints still accept the legacy num_samples request field. Chronos-2 calculates quantiles directly, so lineage records a direct quantile method and a null sample count.
- The existing industry training and backtest entry points retain their Chronos-2 adapter. The serving API continues to reject unapproved trained artifacts.

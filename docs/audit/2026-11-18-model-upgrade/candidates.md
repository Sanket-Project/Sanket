# Forecasting candidates and approval checkpoint

Checked 18 November 2026. The [official fev-bench board](https://huggingface.co/spaces/autogluon/fev-bench)
loaded in the Codex browser. Its default full view displays scaled quantile
loss skill and sorts by win rate. It showed ci-proto, TimeH2O-v1, Timestral-209M,
t0-gamma and Simons-297M near the top. The
[official GIFT-Eval board](https://huggingface.co/spaces/Salesforce/GIFT-Eval)
also loaded and surfaced Granite, OpenTSLM TeeMoE and agent-based systems.
Those are external submissions. The frozen SANKET validation protocol makes
the serving decision.

## Public checkpoints

Pinned revisions and weight bytes below came from the Hugging Face model API.
For any listed model ID, reproduce them with
`Invoke-RestMethod "https://huggingface.co/api/models/${modelId}?blobs=true"`
and inspect `sha` and `siblings`. Sizes are for the named weight file. Small
configuration and licence files are additional.

| Model | Immutable revision | Weight bytes | Commercial terms and disposition |
|---|---|---:|---|
| Chronos-2 | `29ec3766d36d6f73f0696f85560a422f50e8498c` | 477,930,472 safetensors | Apache 2.0. Reference already cached. [Pinned model card](https://huggingface.co/amazon/chronos-2/tree/29ec3766d36d6f73f0696f85560a422f50e8498c) |
| t0-gamma | `fef67abad3eed4f227c7b536a6e8ee4e9ab1080d` | 1,022,492,908 safetensors | Apache 2.0 with LICENSE and NOTICE. First download batch. [Pinned licence](https://huggingface.co/theforecastingcompany/t0-gamma/blob/fef67abad3eed4f227c7b536a6e8ee4e9ab1080d/LICENSE) |
| TiRex-2, fev-bench checkpoint | `acd6153b8ee2179f38cfd3cc4fd64a3c045a424f` | 330,038,640 safetensors | Apache 2.0 with LICENSE and NOTICE. First download batch. The publisher excluded the fev-bench data collection, which contains M5. [Pinned checkpoint](https://huggingface.co/NX-AI/TiRex-2-fevbench/tree/acd6153b8ee2179f38cfd3cc4fd64a3c045a424f) · [fev-bench data card](https://huggingface.co/datasets/autogluon/fev_datasets) |
| TiRex-2, standard checkpoint | `352636173653592b6dceb3fbeee9224ca97952a9` | 330,038,664 safetensors | Apache 2.0. Use the fev-bench variant for the M5 comparison. [Publisher's checkpoint variants](https://huggingface.co/NX-AI/TiRex-2/blob/352636173653592b6dceb3fbeee9224ca97952a9/README.md) |
| ci-proto | `ee3031351a151e3f6febf8c62b53e6ea1008bef6` | 668,895,231 base ckpt, 668,921,710 long ckpt | Custom Apache-derived terms permit commercial use. Externally available services require prominent public attribution and a one-time vendor notice under §10. Confirm willingness to meet those terms and the loader's checkpoint handling before approving. [Pinned licence](https://huggingface.co/ContinuousIntelligence/ci-proto/blob/ee3031351a151e3f6febf8c62b53e6ea1008bef6/LICENCE) |
| Simons-297M | `335dc22e4ce26ca0a8bc567de9e93dbb1bd2ce3a` | 1,188,934,440 safetensors | OpenMDW 1.1 permits commercial use subject to licence and notice obligations. Code pin `0d0042f8da45140172bd36980be08654c0017d8b`. Review training lineage and dependency resolution for a follow-up batch. [Pinned licence](https://huggingface.co/abel-lab/Simons-297M/blob/335dc22e4ce26ca0a8bc567de9e93dbb1bd2ce3a/LICENSE) · [Pinned code](https://github.com/Abel-ai-lab/Simons/tree/0d0042f8da45140172bd36980be08654c0017d8b) |
| iAmTime-base-forecast | `05d3b6f2469945e4da13a5f6d831ce9f9102077e` | 1,208,610,280 safetensors | Apache 2.0. Code pin `a4c90f1a7e2431c0f8b0767d7c6562adeb7a7ced`. Check training lineage and quantile API before the follow-up batch. [Pinned card](https://huggingface.co/anishsaha/iAmTime-base-forecast/tree/05d3b6f2469945e4da13a5f6d831ce9f9102077e) · [Pinned code](https://github.com/anishsaha12/iAmTime/tree/a4c90f1a7e2431c0f8b0767d7c6562adeb7a7ced) |
| Toto 2.0 2.5B | `51a2812bbe449437c01b79c0e425ed578f335f5b` | 9,817,176,960 safetensors | Apache 2.0. Defer this download until there is a reason to allocate the disk and CPU memory. [Pinned card](https://huggingface.co/Datadog/Toto-2.0-2.5B/tree/51a2812bbe449437c01b79c0e425ed578f335f5b) |
| Toto 2.0 22M | `685e4ae3e2be8d8998025e53dd98e7fdcb296a89` | 87,669,368 safetensors | Apache 2.0. Smaller checkpoint for the follow-up batch. `toto-models` installs Toto and additional runtime dependencies. [Pinned card](https://huggingface.co/Datadog/Toto-2.0-22m/tree/685e4ae3e2be8d8998025e53dd98e7fdcb296a89) |
| Timestral-209M | `9874d252ab0aae16f7f7c999f98f98d6ad7d8365` | 837,271,648 safetensors | Modified MIT with attribution and a cap of USD 20M in preceding-month global consolidated revenue. Conditional pending confirmation. Code pin `a534bdbd244d64f3d9d743f46c7bf6fc330ed4ff`. [Pinned terms](https://huggingface.co/mistralai/Timestral-209M/blob/9874d252ab0aae16f7f7c999f98f98d6ad7d8365/LICENSE) · [Pinned code](https://github.com/mistralai/timestral/tree/a534bdbd244d64f3d9d743f46c7bf6fc330ed4ff) |
| TimesFM-3 | `43046b85ec22d584a13f8098c2ed39c889e129c2` | 1,322,898,824 safetensors | Excluded. TimesFM Non-Commercial License v1.0 restricts commercial production. [Pinned terms](https://huggingface.co/google/timesfm-3.0-pytorch/blob/43046b85ec22d584a13f8098c2ed39c889e129c2/LICENSE) |
| TimeH2O-v1 | `1310be782553943a4c520d2810a98ce8f56b2709` | 435,111,800 safetensors | Excluded. Gated weights under H2O's non-commercial model licence. [Pinned card](https://huggingface.co/h2oai/timeh2o-v1/tree/1310be782553943a4c520d2810a98ce8f56b2709) |
| TimeRSI / TimeRSI-1.5 | — | — | TimeRSI wraps TimesFM-3. The 1.5 variant wraps Timestral with task-specific generated forecast programs. Defer the latter pending Timestral eligibility and an equivalent local rolling protocol. [Publisher's implementation](https://github.com/haoxin1998/TimeRSI4FevBench) |
| PDM-Nano | — | — | Publisher offers an API and MCP. No public checkpoint with commercial self-hosting rights was verified. [Publisher's model page](https://www.flashmind.com/en/models/pdm) |
| Granite timeseries ensemble r1 | `90a45c945c731e27b3a3578119ad0406faf5d39f` recipe | Multiple separate member downloads | Apache 2.0 applies to the default recipe. Each member needs a licence and revision check. Defer while the incumbent Python and Torch versions conflict with `granite-tsfm==0.3.12`. [Pinned card](https://huggingface.co/ibm-granite/granite-timeseries-ensemble-r1/tree/90a45c945c731e27b3a3578119ad0406faf5d39f) · [Runtime metadata](https://pypi.org/project/granite-tsfm/0.3.12/) |
| OpenTSLM TeeMoE | `2a31c59078220a1a44ca756b3441ffdac45b2359` | 1,520,573,704 adapters and controller/editor, plus base | MIT covers the TeeMoE artifacts. The Qwen3.6-27B base and any specialist weights have separate terms and resource requirements. Defer for this CPU benchmark. [Pinned card](https://huggingface.co/OpenTSLM/TeeMoE/tree/2a31c59078220a1a44ca756b3441ffdac45b2359) |

The GIFT-Eval entries Taichu-TimeSeries-Agent-v2, STRIDE w/ Synapse, TSRouter,
EXAONE-Forecast-Agent, limix_moe and TW3Cast did not yield a verified, pinned
standalone checkpoint suitable for this local CPU comparison in this pass.
Apache 2.0 checkpoints retain applicable notices and include the licence on
redistribution. Carry each checkpoint's separate terms into any release review.

## First approved batch

| Source | Files | Transfer bytes |
|---|---|---:|
| Hugging Face, t0-gamma revision above | `model.safetensors`, `config.json`, `LICENSE`, `NOTICE` | 1,022,504,927 |
| Hugging Face, TiRex-2-fevbench revision above | `model.safetensors`, `config.json`, `LICENSE`, `NOTICE` | 330,050,700 |
| [PyPI tfc-t0 0.6.1](https://pypi.org/project/tfc-t0/0.6.1/) | `tfc-t0[torch]==0.6.1` wheel | 75,517 |
| [PyPI tirex-2 0.5.0](https://pypi.org/project/tirex-2/0.5.0/) | `tirex-2==0.5.0` wheel | 84,671 |
| [PyPI jaxtyping](https://pypi.org/project/jaxtyping/0.3.11/), [wadler-lindig](https://pypi.org/project/wadler-lindig/0.1.7/), [rotary-embedding-torch](https://pypi.org/project/rotary-embedding-torch/0.9.1/) | Three missing runtime packages, pinned to 0.3.11, 0.1.7 and 0.9.1 respectively | 94,032 |

Total 1,352,809,847 bytes from the listed sources. `Get-PSDrive C` showed
21,671,284,736 free bytes before the work. The downloads completed on
18 November 2026 with an allowlist for the named weights and metadata. The
ML environment already had Torch, Hugging Face Hub, safetensors, einops and
narwhals. The candidate runtime packages were installed from PyPI with
`uv pip install --no-deps`. The versions are in
[`requirements-candidates.txt`](../../../backend/ml/benchmarks/requirements-candidates.txt).
These runtimes are used by the benchmark.

## Validation decision

For each candidate, run the same hashed datasets, validation origins, horizons
and CPU settings as the reference. Require the same eligible SKU-week
population as Chronos-2. A candidate must have lower quantile loss in at least
two datasets, at most 0.5 percentage points higher WAPE on each, inclusive
75–90% P10–P90 coverage on each, and at most twice the reference's CPU inference
wall time on each. Record signed bias and the elapsed time as emitted by the
harness. Retain Chronos-2 on a tie. An optional two-model ensemble uses the
pointwise median of member quantiles and charges for both prediction passes.
Choose its members from validation, then freeze them before any test run.

The local split prevents future observations from entering a forecast. Public
pretraining is a separate question. TiRex-2's fev-bench checkpoint documents
excluding that source corpus. [Chronos-2's technical report](https://arxiv.org/html/2510.15821v1)
reports zero fev-bench leakage under its protocols, while its cited
[upstream data collection](https://huggingface.co/datasets/autogluon/chronos_datasets/tree/main/m5)
includes M5. Verify which M5 rows the pinned checkpoints saw before treating
local M5 results as independent evidence. The two fashion workspaces also have
unconfirmed data origin. A validation winner requires review before any
held-out run or serving change.

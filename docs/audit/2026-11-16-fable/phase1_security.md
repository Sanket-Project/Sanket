# Phase 1 — security review

Started 17 Nov 2026 on `audit/2026-11-16-fable`. A defensive review of our own
code against the checklist in the audit brief. Each finding cites the line that
causes it. "Verified" means I read the code path end to end or queried the live
dev database; anything less is labelled.

Update 17 Nov, afternoon: on your instruction to complete all four phases, S1
and S4 are fixed. S1 is fixed only for the part that was exploitable and that
`rbac.py` already promised: **viewers are read-only**. The two open questions in
the role matrix (may analysts import data, may viewers acknowledge alerts) are
still yours; nothing about analysts changed, and viewers now cannot acknowledge.

## Findings

| ID | Severity | Location | Finding | Exploit scenario | Status |
|---|---|---|---|---|---|
| S1 | **High** | `backend/app/routers/skus.py:88,159,427,499`; `integrations.py:94,194,237`; `integrations_hub.py:144,284,319`; `forecasts.py:70,89,129`; `decisions.py:172,221,260`; `products.py:305,435`; `management_reports.py:194,273`; full list in Appendix A | Most mutating endpoints have no role check. `rbac.py:13–24` says viewers are read-only and mutations need at least `admin`, but only one router (`buying_sheet.py:29`) uses `require_role`, and only some handlers use `require_admin` or an inline `role not in` check. The same file is inconsistent: `skus.py:302,370` are admin-only, while `delete_sku` (`skus.py:427`) is open to every member. No middleware blocks writes by role (`middleware/tenant_context.py:150–153` only records it). | Invites default to `viewer` (`schemas/invite.py:15`). Confirmed by reading the handlers: any invited viewer can delete SKUs, disconnect Shopify or any other integration, and start forecast refreshes (CPU cost). The static scan shows the same missing check on about 40 more handlers, including connecting sources, importing data, accepting decisions and sending report emails; those still need the per-endpoint test. With `SANDBOX_ENABLED=true`, an anonymous visitor gets a viewer token for the shared demo tenant (`auth.py:349`) and can vandalise it. | **Fixed (test).** One deny-by-default rule in `TenantContextMiddleware` (`middleware/tenant_context.py`): a `viewer` token gets 403 on every POST/PUT/PATCH/DELETE except its own session (`/auth/*`), its own email preferences, and requests that compute without storing (AI Q&A and summaries, scenario simulate and interpret, report previews), listed in `rbac.viewer_may_write`. New endpoints are closed to viewers by construction. Tests: `tests/test_viewer_read_only.py` (21) and `tests/test_rbac.py::test_viewer_cannot_delete_a_sku_or_disconnect_an_integration` (failed before: the viewer got 404 from inside the delete handler). Analyst-level gaps in Appendix A remain open pending the matrix decision. |
| S2 | Low | `backend/app/core/webhook_replay.py:70–79`; `routers/integrations.py:396–412` | Shopify replay protection fails open. Shopify sends no timestamp, and dedupe keys on `X-Shopify-Webhook-Id`, which the HMAC does not cover (it signs the body only). With the header removed or changed, or Redis unavailable, a captured signed body is accepted again. | Ingestion replaces an order's rows by order id (`shopify_sync.py:343–357`), so a replay cannot double-count. It can roll an order back to an older signed version, such as before an edit. Requires capturing a signed body. The same module guards Razorpay (`routers/billing.py:411–429`), where the event's `created_at` does give a freshness check; while Redis is down, a duplicate billing event inside the freshness window is processed again. | Open. Proposed fix: compare the payload's `updated_at` with the stored version and drop older ones; make billing state changes idempotent on the event id in Postgres, not only Redis |
| S3 | Low | `backend/ml/sanket_ml/models/base.py:90–92` | `BaseForecaster.load` calls `joblib.load(path)` with no integrity check. | No production caller today (`grep` finds none); serving loads artifacts only through `verified_artifact_bytes` (`inference/service.py:130–135`). A future caller pointed at a tenant-writable path would get code execution. | Open. Proposed: route through the verifier or delete the method |
| S4 | Low | `docker-compose.yml:167–168`; `ml/sanket_ml/inference/api.py:228–259` | The ML API port is published on all host interfaces, and `/health` and `/metrics` need no token. | Discloses the model repo, device and throttle counters to anyone who can reach the host. `/forecast` itself is token-gated and fails closed when no token is set (`api.py:121–142`). | **Fixed.** `docker-compose.yml` publishes `127.0.0.1:8001:8001`; the backend reaches the service over the compose network. Not run under Docker in this audit. |
| S5 | Low | `frontend/package.json` | `npm audit` (17 Nov, 628 packages): 37 advisories (3 critical, 15 high, 18 moderate, 1 low). None has a path in the shipped app on current evidence. Critical `websocket-driver` arrives via `firebase` → `@firebase/database` → `faye-websocket`, which is Node-side; the app imports neither Firestore nor the Realtime Database. Critical `tinypool` and `vitest` are test-only. The React Router open-redirect advisories need navigation to an attacker-chosen path, and `src/` never navigates to a `next`/`redirect` query value. | Dev-only items (Vite, Vitest, esbuild) matter when a dev or Vitest UI server is reachable from the network. Runtime packages with advisories: `axios`, `react-router-dom`, `zod`, `exceljs` (via `uuid`), `firebase` (via `@grpc/grpc-js`). | Open. Proposed: upgrade those runtime packages in one change with the full frontend checks, then `npm audit fix` for the dev tree |
| S7 | Medium | `backend/alembic/versions/64b00842a1e6_add_bypass_rls_to_policies.py:110-114` (`trend_signals_modify`); `routers/trends.py:287-296` | The modify policy on `trend_signals` is `FOR ALL ... USING/WITH CHECK (bypass_rls() OR tenant_id IS NULL OR tenant_id = current_tenant_id())`. Every tenant session may therefore insert, update or delete the **global** rows (`tenant_id IS NULL`) that every tenant reads. Global rows are written only by the signal pipeline (`signal_pipeline.py:187`, no tenant session); no API route was found that writes user-supplied content into them. Separately, `POST /trends/refresh` lets any member of any tenant force the shared global fetch. | Defence in depth: any SQL injection or future bug in any tenant code path could poison or erase every tenant's signals. The refresh route lets one tenant spend the shared external-API quota. | Open. Proposed migration: keep `tenant_id IS NULL` in the SELECT policy, drop it from the modify policy's USING and WITH CHECK so only the pipeline (no tenant context) writes global rows; restrict `/trends/refresh` to admins. A policy change, so it waits for your approval |
| S6 | Info | `ml/sanket_ml/inference/api.py:262–271` | The ML API trusts the `tenant_id` the caller sends. | Mitigated: one shared service token, constant-time comparison, fail-closed. Anyone holding the token can request any tenant's forecast, so the token must never leave the backend. | Accepted for now; noted for a later signed-claim design |

### Proposed role matrix for S1 (needs your approval)

Based on the role definitions in `backend/app/core/rbac.py:15–20`:

| Action | owner | admin | analyst | viewer |
|---|---|---|---|---|
| Read anything in the workspace | ✓ | ✓ | ✓ | ✓ |
| Run forecasts, backtests, hybrid scenarios; accept or dismiss decisions; acknowledge alerts | ✓ | ✓ | ✓ | — |
| Import data, edit products and SKUs, change workspace settings | ✓ | ✓ | — | — |
| Connect, sync or disconnect integrations; delete SKUs; send report emails | ✓ | ✓ | — | — |
| Billing, members, workspace deletion | ✓ (`require_role_db`) | — | — | — |

Two open questions decide parts of this matrix. Should analysts import data? Should a viewer be able to acknowledge an alert?

## Checked and sound

| Brief item | Evidence |
|---|---|
| `session_no_rls()` / `bypass_rls()` | `session_no_rls` is now an alias for a plain session with no bypass (`core/database.py:96–104`). The only `app.bypass_rls` writes are inside the role self-checks (`database.py:187`, `inference/service.py:50`), which refuse to start under a superuser or BYPASSRLS role. |
| Background workers | Tenant discovery uses a separate role that must not be able to read any customer table, or the worker refuses to start (`database.py:119–137`). |
| `X-Industry-Code` escalation | The header can now only agree with the token; a mismatch returns 403 (`middleware/tenant_context.py:116–148`). |
| Dev login in production | `/auth/dev-login` returns 404 when `is_production` (`routers/auth.py:260–261`). |
| Sandbox session | Off by default (`config.py:122`, `sandbox_enabled=False`); see S1 for what it exposes when on. |
| Shopify webhook HMAC | Constant-time comparison, and an empty secret or header is rejected (`integrations/shopify_client.py:28–35`). |
| Razorpay webhook signature | Verified by the Razorpay SDK before processing (`routers/billing.py:403`, `billing/razorpay_client.py:345–349`). Idempotency not yet checked. |
| SSRF through the SQL connector | DNS resolved once, every answer must be a public address, the driver connects to the pinned IP, and TLS 1.2+ still verifies the original hostname (`integrations/network_safety.py:34–73`, `sql_source.py:122–135`). |
| Unsafe deserialisation in serving | No `torch.load`, `pickle` or `trust_remote_code` in `backend/app` or `sanket_ml`. Serving `joblib.load`s only hash-verified bytes. |
| JWT signing and expiry | Every `jwt.decode` pins `algorithms=["HS256"]` and requires `exp` (`core/firebase_auth.py:182–187`, `routers/management_reports.py:80–85`, `integrations/v2/upload.py:48`, `integrations/import_profiles.py:23`). HS256 dev tokens are accepted only outside production (`firebase_auth.py:180`). |
| Refresh tokens and revocation | Refresh tokens are Firebase-managed; logout revokes them (`routers/auth.py:479`), and ID tokens get a cached revocation check (`firebase_auth.py:209–240`, `config.py:100`). Reuse detection is Firebase's, not ours. |
| Audit trail | Live check on `sanket_recovered_20261026`: `sanket_app` has SELECT and INSERT only on `audit_log` (no UPDATE, DELETE or TRUNCATE). The table is owned by `postgres`, and `no_update_audit` / `no_delete_audit` rules exist. Command: the `has_table_privilege` query in Appendix B. |

## Not yet checked

- `require_role` vs `require_role_db` on billing mutations (billing handlers have no handler-level role check at all; see Appendix A).
- WebSocket channel scoping (`routers/websocket.py:24`); pgvector similarity queries; Redis cache keys (a quick scan found no unscoped key literals, which is not proof).
- WooCommerce webhooks; Shopify OAuth state and nonce; whether each Razorpay event handler is idempotent on its own.
- Competitor scraper URL handling; dynamic SQL identifiers in column mapping.
- File import: XLSX zip bombs and XML entities, size and row limits; CSV formula escaping on every export (helpers exist in `services/spreadsheet.py` and `services/forecast_board_export.py`; coverage not yet checked).
- CORS origin list in production config, rate limiting, error verbosity.
- Python dependency and container scans: `pip-audit` is not installed and Trivy has no vulnerability database cached; both need a download, which needs your go-ahead. (`npm audit` is done; see S5. Command: `cd frontend && npm audit --json`.)

## Appendix A — mutating handlers with no role check in the handler

Produced by an AST scan of `backend/app/routers` for POST/PUT/PATCH/DELETE
handlers with no `require_role*`, `require_admin`/`require_owner` alias or
inline `role` check in the signature or body (63 hits). Public by design and
excluded from S1: `auth.py` (session, dev-login, sandbox-session, logout,
signup, google-signup, accept-invite), webhooks (`/shopify/webhook`,
`/razorpay/webhook`), `demo_request.py`, and the token-authenticated push
`integrations_hub.py:736`. Several `ai.py` and import handlers call services
that do check roles (`services/llm/policy.py:111,138`,
`services/llm/quality_review.py:14`, `services/llm/product_cleanup.py:78`,
`services/integrations/import_review.py:35`), so S1's fix starts with a
viewer-token test for each remaining handler to confirm it before guarding it.

Read in full and confirmed open to viewers: `DELETE /skus/{id}`,
`DELETE /integrations/{provider}`, `DELETE /integrations/shopify`,
`POST /forecasts/refresh`.

Remaining handlers: `billing.py:223,259,328`; `communications.py:74`;
`decisions.py:172,221,260`; `forecasts.py:89,129`; `hybrid_forecast.py:78,171`;
`industry_router.py:156`; `integrations.py:94,194`; `integrations_hub.py:144,319,464,512,531,551,571,884,900`;
`management_reports.py:158,194,242,273`; `products.py:305,435`;
`sales_analytics.py:719`; `scenarios.py:90`; `shortage_alerts.py:67,110`;
`signals.py:50`; `skus.py:88,159,499`; `trends.py:62`.

## Appendix B — commands

```bash
# Live audit_log privileges (read-only), from backend/
.venv/Scripts/python.exe -c "import asyncio; from sqlalchemy import text; from sqlalchemy.ext.asyncio import create_async_engine; from app.config import get_settings
async def m():
    e = create_async_engine(get_settings().database_url)
    async with e.connect() as c:
        for p in ('SELECT','INSERT','UPDATE','DELETE','TRUNCATE'):
            print(p, await c.scalar(text(\"select has_table_privilege('sanket_app','public.audit_log',:p)\"), {'p': p}))
    await e.dispose()
asyncio.run(m())"
```

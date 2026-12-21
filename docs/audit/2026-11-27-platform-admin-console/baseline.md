# Platform admin console: M0 baseline

Recorded 28 November 2026, before any console code, on branch
`feat/platform-admin-console-v2` at `a434936`. That commit holds the 19 Nov work
as nine reviewed commits (`4a60dec`…`7f0b10a`), plus the console design
documents. Later milestones compare against this record test by test, so a
pre-existing failure is never reported as a regression.

## Results

| Suite | Command | Result |
|---|---|---|
| Backend | `cd backend && env -u MIGRATION_DATABASE_URL uv run --locked --no-sync pytest -q --tb=line -p no:cacheprovider` | **1,675 passed**, 0 failed, 14 warnings (deprecations), 18 min 40 s |
| Frontend types | `npm run typecheck` | clean |
| Frontend lint | `npm run lint` | 0 errors, **5 warnings** (listed below) |
| Frontend unit | `npx vitest run --reporter=dot` | **903 passed** in 150 files, 613 s |
| Frontend build | `npm run build` | built in 1 min 7 s, with the existing warning about chunks over 500 kB |
| Chromium E2E | `npx playwright test chart-readability.spec.ts sku-board.spec.ts workspace-controls.spec.ts quick-actions.spec.ts premium-minimal.spec.ts release-admin.spec.ts --project=chromium --reporter=list` | **109 passed, 22 failed**, 2.8 min |

On 19 November the five older Chromium suites showed 105 passed and 22 failed.
Today's run adds the four `release-admin.spec.ts` tests, which all pass. The 22
failures carry the same names as on 19 November.

The committed tree was also checked on its own, in a throwaway worktree:
`alembic heads` printed `0043 (head)`, and `app.main.create_app()` imported and
built its routes.

### The 22 Chromium failures already present

- `chart-readability.spec.ts:5` "readable dashboard charts", at 390px and
  1280px, light and dark (4 tests).
- `chart-readability.spec.ts:60` "dashboard prioritizes honest unavailable
  states", at 390px and 1280px (2 tests).
- `premium-minimal.spec.ts:22` "light workspace has the approved palette and
  fits", at 390, 768, 1280 and 1536px (4 tests).
- `premium-minimal.spec.ts:53` "dark mode and reduced motion keep the same
  usable hierarchy".
- `premium-minimal.spec.ts:72` "forecast legend visually distinguishes recorded
  demand from the prediction".
- `premium-minimal.spec.ts:95` "source-unavailable review" for Terms, Privacy
  and NotFound, each as light mobile and dark desktop (6 tests).
- `premium-minimal.spec.ts:136` "Profile avatar" and "Settings avatar uses the
  readable dark accent foreground" (2 tests).
- `premium-minimal.spec.ts:142` "import action uses the readable dark accent
  foreground".
- `premium-minimal.spec.ts:147` "account popover avatar uses the readable dark
  accent foreground".

### The 5 lint warnings already present

- `src/components/charts/ForecastChangeExplanation.tsx` 42:17 and 88:17:
  `react-refresh/only-export-components`.
- `src/components/forecast-board/SkuCard.tsx` 5:14:
  `react-refresh/only-export-components`.
- `src/components/sales/WarehouseSelector.tsx` 6:14:
  `react-refresh/only-export-components`.
- `src/pages/HybridForecasts.tsx` 112:6: `react-hooks/exhaustive-deps` (the
  `finishRun` dependency).

## Environment

- **Docker.** Docker Desktop was not running. On first start its backend
  crashed: `initializing Secrets Engine: rename …/docker-secrets-engine/engine.sock
  …engine.sock.stale: The file cannot be accessed by the system`.
  - The stale socket was a 0-byte reparse point from 27 Nov 10:19. Windows
    refused to delete it with `Remove-Item`, `del` and `fsutil`, all with error
    1920, and no process held it.
  - The folder `%LOCALAPPDATA%\docker-secrets-engine` was renamed to
    `docker-secrets-engine.stale-20261128`, which is reversible. Docker then
    started, at Engine 29.9.2. "Reset to factory defaults" was not used.
- **Ports.** `127.0.0.1:8000` was held by an unrelated process: PID 8376,
  `pythonw.exe "D:\Sanket Marketing Agent\scripts\serve.py" --port 8000`. It was
  left running.
  - Playwright starts its own Vite server on 5173 and proxies `/api` to
    `127.0.0.1:8000`. Any spec that calls the real API during this run reached
    that unrelated server, not SANKET.
  - The suites above are fixture-backed. The same port owner must be checked
    again before the M1 E2E comparison.
  - Ports 8001, 8010 and 5173 were free before the run.
- **Index.** The user's staged deletion of `backups/backend.env.before-timeout`
  stayed staged and was not committed.

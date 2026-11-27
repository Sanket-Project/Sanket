# Workspace release administration implementation plan

Each item begins with a failing focused check. Repeat it after the minimum implementation. Review the completed diff and run the full suites after integration.

| Task | Verification |
| --- | --- |
| 1. Define workspace and industry release state, job and CSV metadata tables with forced RLS. | Upgrade a disposable database and demonstrate isolation and constrained role grants. |
| 2. Mount authenticated admin reads and lineage. | Check owner and admin reads, viewer and revoked role denials, and foreign workspace and industry IDs. |
| 3. Implement queue submission, retry, and recovery. | Replay the same command, reject a mismatched replay, and verify a queue error is recoverable. |
| 4. Separate signed candidates from model activation. | Cover signed candidate pass, rejection, stale and corrupt candidates, fall back to native Chronos‑2, and verify used version lineage. |
| 5. Run the scoped ML job worker over the shared Redis transport. | Exercise the bounded queue, lease claim, safe failure result, and interrupted attempt recovery. |
| 6. Apply owner-only promotion and rollback with a live verification check. | Verify conflict handling, rollback to native, audit state and duplicate commands. |
| 7. Collect CSV audit metadata at the current endpoint. | Verify upload bounds, safe failure and elapsed time, and absence of names or rows in the read model. |
| 8. Install and pin the approved Astryx and React releases. | Resolve packages with npm, review the generated Astryx guidance in scratch, and run the frontend checks. |
| 9. Build the Astryx admin screens and action dialogs. | Exercise workspace navigation, denied access, reads, error and empty states, command confirmation and refresh in Chromium. |
| 10. Repair the existing release chain and runtime wiring in local manifests. | Render both overlays and check image identity, private ML, separately bound runtime and migration credentials, and worker readiness. |
| 11. Record canary and rollback procedures and local evidence. | Verify baseline, integration, fallback and restore results. Record platform and tenant requirements for a staging run. |

Use the existing actively edited checkout. Keep implementation ownership disjoint, review each area before integration, and keep any staging or production changes behind the approved environment boundary.

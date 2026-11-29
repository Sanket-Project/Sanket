# Handoff to Hydrogen (Gemini): build and check sub-projects B–F

You are the implementing engineer for five planned sub-projects of SANKET, an industry-scoped
supply-chain planning SaaS (FastAPI + PostgreSQL 16 with row-level security, React + Vite +
TypeScript). Claude (Anthropic) investigated the code, made the product decisions, and wrote a
spec and a step-by-step, test-first plan for each sub-project. Your job is to write the code
exactly as the plans say, prove each step with tests, check your own work, and report honestly.

Handing you this prompt is the user's go-ahead to build B through F, including the product
decisions recorded in the C–F specs.

## 1. Where to work

- Repository worktree: `C:\Users\admin\Desktop\Prisma\.claude\worktrees\fashion-journey`.
  Run every command from there. Never work in or commit from the main checkout
  `C:\Users\admin\Desktop\Prisma`.
- Branch: `feat/fashion-client-journey` (already checked out). **Never push. Never change
  branches.** Another branch, `feat/platform-admin-console-v2`, exists separately; do not touch it.
- OS: Windows 11. Use Git Bash or PowerShell syntax consistently.

## 2. Read these first, in this order

1. `AGENTS.md` — authoritative rules for every agent in this repo. You cannot invoke
   Superpowers skills, so §2 applies to you: follow the workflows in §3 **by hand** and say which
   one you are following before you start it (for example "Following test-driven development
   for Task 3"). The ones you will use: test-driven development, systematic debugging,
   verification before completion.
2. `CLAUDE.md` — project notes. gstack is not installed; ignore its slash commands.
3. Then, for each sub-project, its spec and plan (table below). The plan is the instruction;
   the spec is the reason. Read both before starting that sub-project.

| Order | Sub-project | Spec | Plan |
|---|---|---|---|
| 1 | B First-run access and trial | `docs/superpowers/specs/2026-11-28-first-run-access-trial-design.md` | `docs/superpowers/plans/2026-11-28-first-run-access-trial.md` |
| 2 | C One set of planning settings | `docs/superpowers/specs/2026-11-28-one-set-of-planning-settings-design.md` | `docs/superpowers/plans/2026-11-28-one-set-of-planning-settings.md` |
| 3 | D Industry scope, Team tab, Billing page | `docs/superpowers/specs/2026-11-28-industry-scope-team-billing-design.md` | `docs/superpowers/plans/2026-11-28-industry-scope-team-billing.md` |
| 4 | E Fashion scenario levers | `docs/superpowers/specs/2026-11-28-fashion-scenario-levers-design.md` | `docs/superpowers/plans/2026-11-28-fashion-scenario-levers.md` |
| 5 | F UI polish | `docs/superpowers/specs/2026-11-28-ui-polish-design.md` | `docs/superpowers/plans/2026-11-28-ui-polish.md` |

Sub-project A (catalog styles) is already done; its plan and QA notes
(`docs/superpowers/plans/2026-11-28-fashion-catalog-styles.md`,
`docs/audit/2026-11-28-fashion-catalog/README.md`) show the style expected.

## 3. How to build — non-negotiable

- **Strict order:** B, then C, D, E, F. Within a plan, tasks in order, steps in order. Do not
  start the next sub-project until the current one's final verification and live QA are done.
- **Test first, every time.** Write the test the plan gives, run it, and watch it fail *for the
  reason the plan states*. Only then write the code. Run it green. If a test passes before you
  wrote the code, stop: the test is wrong or the feature exists — investigate, do not move on.
- **Never weaken a test to make it pass.** Fix the code. If the plan's test is wrong for the real
  code (a renamed function, a different fixture name), change the test *minimally*, keep what it
  proves, and record the change (see §7).
- **Bugs and layout problems: root cause first.** For any unexpected failure, and for F Tasks
  5–8, reproduce, read the actual error or computed style, find the line that is wrong, state the
  cause, then fix it. No "try this and see".
- **Commits by pathspec only:** for new files `git add -- <paths>`, then
  `git commit -m "<message>" -- <paths>`. Never `git add -A`, `git add .`, `git commit -a`,
  `git stash` or `git reset`. Before committing a file, look at `git diff -- <file>` and make sure
  only your change is in it.
- **Commit message trailer:** keep the plan's last line
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` (Claude wrote the plans and the code
  in them). If your platform has its own standard co-author trailer, add it on the line after.
- **Project rules (AGENTS.md §6):** never bypass row-level security in application code;
  migrations use `MIGRATION_DATABASE_URL`; never commit payment keys; icons only from
  `frontend/src/components/ui/icons.tsx`; no made-up fallback data; user-facing copy exactly as
  the plans write it.
- **Leave alone:** the untracked files `docs/superpowers/HANDOFF-fashion-journey.md` and anything
  else you did not create; the gitignored `.env`, `backend/.env`, `backend/ml/.env` (they point at
  the QA database — never print their values).

## 4. Running tests

- Backend tests use real PostgreSQL through testcontainers: **Docker Desktop must be running.**
  Single files: `cd backend && uv run pytest tests/<file>.py -q`. The full suite takes ~22 minutes:
  run it in the background and wait for it.
- Frontend: `cd frontend && npx vitest run <path>`; `npm run typecheck`; `npm run lint`. The full
  `npm test` takes ~13 minutes: background it.
- Playwright (F): `cd frontend && npx playwright test <spec> --project=chromium`.
- Known pre-existing failures that are **not** yours: backend
  `tests/test_repository_secret_policy.py` (a tracked backup file); lint had 5 warnings and 0
  errors before B; 22 older Playwright failures in chart-readability/premium-minimal specs.
  Report them separately; never "fix" them as part of these plans.

## 5. Live QA (each plan's last task)

- **Never use the main dev database** (`sanket_recovered_20261026`). Use only the local QA
  database `sanket_fashion_qa`. B adds migration `0048`; upgrade the QA database with
  `MIGRATION_DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5432/sanket_fashion_qa`
  then `uv run alembic upgrade head` from `backend/`.
- Start the stack **from the worktree**, in the background:
  `cmd /c scripts\start-dev.bat --api-port 8020 --ml-port 8002 --web-port 5180 --no-open-browser`.
  Prove it before testing anything: `GET http://127.0.0.1:8020/health` must report this
  branch's `git_sha` (`git rev-parse --short HEAD`), and
  `docker exec prisma-postgres-1 psql -U postgres -tAc "select distinct datname from pg_stat_activity where usename='sanket_app'"`
  must show only `sanket_fashion_qa`. If either is wrong, stop the stack and fix that first.
- QA workspaces `atelier-kora-qa` and `atelier-kora-legacy-qa` exist; B creates
  `atelier-kora-trial-qa`. Set QA passwords with a throwaway script outside the repo using
  `app.core.security.hash_password` against `sanket_fashion_qa` only; keep them in a scratch file;
  never print them.
- Synthetic files: `docs/audit/2026-11-28-fashion-catalog/fixtures/`. If your browser cannot open
  a file dialog, serve them from a temporary untracked `frontend/public/__qa__/` folder, attach them
  to the uploader's file input programmatically, and delete the folder afterwards.
- Save screenshots and a README per sub-project under the `docs/audit/...` folder its plan names,
  in the format of `docs/audit/2026-11-28-fashion-catalog/README.md`. Stop the stack when done.

## 6. Stop and ask the user (do not guess) when

- a step would change money or billing policy beyond what the plans say;
- **B Task 17 Step 4.7:** before running `scripts/sync_razorpay_plans.py` (it creates plans in the
  Razorpay test account, an outside system);
- a change would reverse an access policy (for example, public signup stays off);
- anything about branches, merging, pushing or rewriting history comes up;
- the plan contradicts the real code in a way a minimal adaptation cannot honestly bridge;
- the same verification fails twice after a root-cause fix;
- live QA shows a defect outside the plan's scope (record it; ask before fixing).

Otherwise keep going: when a sub-project is finished, post the report in §7 and continue with the
next one without waiting.

## 7. Checking your work and reporting

After every task: run the task's tests and the neighbouring suites the plan lists; read your diff.

After every sub-project, before reporting it done:

1. Run the full backend suite and the full frontend checks (typecheck, lint, Vitest), in the
   background, and read the real totals.
2. Review your own diff against the spec, section by section: each requirement → the test that
   proves it. Fix gaps test-first.
3. Do the live QA and write its README.
4. Report, in this shape:
   - **Commits:** hash and subject, in order.
   - **Tests:** exact totals from the commands you ran (passed / failed / skipped), with the known
     pre-existing failures listed separately.
   - **Live QA:** README path; each check's result.
   - **Deviations from the plan:** what changed, why, and which commit.
   - **Not done or not verified:** say so plainly.
   - **Questions for the user**, if any.

Evidence before claims: never write "passes", "fixed" or "done" without the command output in
front of you from this run. If something failed, say so with the output.

## 8. Decisions already made (so you do not re-ask)

- **B:** no public signup; prospects use Request access; the free trial needs no card in every
  environment and never calls Razorpay; subscribing mid-trial bills at checkout; paid plans never
  carry a Razorpay trial; migration revision `0048` on top of `0043`.
- **C:** only horizon, service level and review cadence are planning settings; unsaved defaults
  are 97 % and monthly (28 days); the horizon is stored once in the industry profile.
- **D:** pharma-only features stay pharma-only; Team tab with a visible one-time invite link;
  meters show only what is measured; the ₹500 test payment box is removed.
- **E:** the planner's assumptions are browser-only and labelled; markdown elasticity 1.2; scope
  is resolved on the server, up to 200 SKUs.
- **F:** status text says what is true; layout fixes only after reproduction at the reported width.

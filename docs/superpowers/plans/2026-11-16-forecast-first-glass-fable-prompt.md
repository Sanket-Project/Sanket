You are building an approved redesign of SANKET, our forecasting and supply-chain SaaS.

- Repo: `C:\Users\admin\Desktop\Prisma`
- Branch: `design/premium-minimal-pass-2`
- The design is finished and approved by me. Do not re-run brainstorming or re-open decisions. Your job is to build it, well.

## Read first, in this order

1. `AGENTS.md` (authoritative), then `CLAUDE.md`.
2. The spec: `docs/superpowers/specs/2026-11-16-forecast-first-glass-design.md`
3. The plan: `docs/superpowers/plans/2026-11-16-forecast-first-glass.md` (19 tasks, 0–18, each with tests and code)
4. The approved mockups: `docs/audit/2026-11-16-forecast-first-glass/mockups/`. Glass option **A, subtle frost**, is the one I chose.
5. Your memory index, especially: pathspec commits, dev-stack port collisions, preview-launcher env isolation, backend tests need Docker, premium-minimal pass 2.

## What we're building

Clients buy Sanket for its forecasting: demand forecasts, hybrid trend-adjusted forecasts, and the buy plan that follows. So the forecast becomes the main attraction:

- **Dashboard.** Its order is now: 1) **What we predict**, a big headline forecast with the chart and a "Plan my next order" button that turns into a win on hover; 2) **What to do about it** (Buy plan, Top decision, Stock at risk); 3) two folded sections (Stock check, Can you trust this forecast?).
- **Forecasts page.** Forecasts and Hybrid merge into one page with Standard | Hybrid (Scenario) tabs, answer first.
- **Left nav.** Folds 16 links into 8 labelled groups, forecasting first.
- **Search.** The top bar gets a small "Search or jump to…" box (Ctrl K / ⌘K) that opens a quick actions modal: pages, actions, and SKU and product search through a new tenant-scoped `GET /api/v1/products/search` endpoint.
- **Look.** Everything gets subtle frosted glass over a soft static colour wash.

## How to work

- Execute the plan task by task with `superpowers:subagent-driven-development`, or `superpowers:executing-plans` if you work inline.
- Strict TDD on every task (`superpowers:test-driven-development`).
- Use `superpowers:systematic-debugging` for anything that breaks.
- Use `superpowers:requesting-code-review` and `superpowers:verification-before-completion` before you call it done.
- Keep the evidence file current: `docs/audit/2026-11-16-forecast-first-glass/verification.md`.
- If the code in the plan no longer matches a file (other sessions have touched these files), keep the plan's intent, adapt, and note it under "Adaptations".

## Standing mandate from me: improve as you build

While redesigning, if you find or feel you can add or improve a feature, go ahead and implement it. Don't stop to ask me.

The same discipline still applies: a failing test first, fail honestly (never show an invented or placeholder number), icons only from `src/components/ui/icons.tsx`, and RLS untouched.

Good targets:
- broken or missing states
- confusing labels
- a step quick actions could save
- panels the glass sweep missed
- charts that hide their takeaway
- slow queries you notice

**Still ask me first** for any of these:
- database migrations or schema changes
- new dependencies
- changes to auth, tenancy, RBAC or billing
- removing a page or feature
- changing what a business number means or how it is calculated
- sending messages or email, or calling a new external service

Do improvements between plan tasks, never mid-task. Give each one its own tests and, where the files are committable, its own commit. Log every one in `verification.md` under "Improvements log", and list them in your final report.

## Working-tree rules (not negotiable)

- The checkout has about 400 uncommitted changes from earlier sessions. I also keep `backups/backend.env.before-timeout` **staged** on purpose; it must never enter your commits.
- Never use `git add -A`, `git commit -a`, `stash`, `reset`, `checkout -- <file>`, or switch branches.
- Commit only with an explicit pathspec: `git commit -m "…" -- <paths>`. Check `git diff --cached --name-only` first.
- **Files that already had uncommitted edits:** edit them, but do not commit them. The plan lists them, and `git status --short -- <file>` tells you for any other file. Record them under "Uncommitted edits" for me to review.
- **Commit:** files you create, files that were clean, and docs.
- Don't push.

## Environment

- **Machine:** Windows.
- **Docker:** Docker Desktop must be running for backend tests (testcontainers).
- **Dev stack:** use the `sanket-dev-stack` launch entry, or `sanket-dev-stack-alt` (web :5180 / API :8020 / ML :8002) if :5173 is taken. Always check who owns a port before trusting what you see.
- **Browser:** gstack is not installed, so `/browse` doesn't exist. Use the in-app Browser pane for the live walk and say so.
- **Sign-in:** if a page needs signing in, ask me to do it. Don't enter credentials yourself.
- **Data:** walk the live screens on the sample-ethnicwear workspace (or my Swecha workspace) in light and dark mode, at 1440px and 390px.

## When you finish

Report:
- what shipped, screen by screen
- every improvement you made on your own, and why
- what's committed versus left uncommitted for my review
- real test results (counts, and anything that failed)
- anything not done or not verified

One product question is still open and is mine to answer: the Decisions queue and the Buying sheet give two different answers to "what should we buy". Don't merge them.

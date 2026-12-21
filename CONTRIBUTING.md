# Contributing to SANKET

Thank you for contributing. Before opening a pull request, review [`AGENTS.md`](AGENTS.md) for repository-wide engineering rules (especially tenant isolation / PostgreSQL RLS, icon imports, and honest error handling).

## Workflow

1. Create a branch from `main` using a descriptive prefix (`feat/`, `fix/`, `chore/`, `docs/`).
2. Keep changes focused and small. Never commit secrets, `.env` files, or real customer data.
3. Run the relevant verification checks locally before pushing:
   ```bash
   # Frontend
   cd frontend && npm run typecheck && npm run lint && npm test

   # Backend
   cd backend && uv run ruff check app tests && uv run ruff format --check app && uv run mypy app && uv run pytest

   # ML service (when touching backend/ml/)
   cd backend/ml && uv run ruff check sanket_ml && uv run pytest
   ```
4. Open a pull request against `main` using the PR template.
   - All always-on CI checks (`secret-scan`, `bandit`, `codeql`, `checks`) must pass.
   - Resolve review conversations before merging.
   - Prefer **Create a merge commit** when merging branches whose commit SHAs are referenced in `.gitleaksignore` (do not squash-merge or rebase-merge those branches).

## Supply-Chain Rules

- Pin every GitHub Action in `.github/workflows/` to a full-length 40-character commit SHA (with the release tag in a trailing comment).
- Keep workflow `permissions:` least-privilege (`contents: read` at the top level; elevate only on the specific job that needs it).
- Do not add entries to `.gitleaksignore`, `.trivyignore`, or `pip-audit-ignore.txt` without inspecting the finding and documenting why it is waived.

## Security Issues

Never open a public issue for a vulnerability. See [`SECURITY.md`](SECURITY.md).

## Summary
<!-- What changed and why? Keep it concise and easy to review. -->

## Type of change
- [ ] Feature
- [ ] Bug fix
- [ ] Refactor / cleanup
- [ ] CI / infrastructure / dependencies
- [ ] Documentation

## Risk & compatibility checks
- [ ] Tenant isolation (PostgreSQL RLS) is preserved; no superuser bypass in app code
- [ ] No secrets, tokens, or real customer data committed
- [ ] If database migrations changed, they are forward-safe and documented
- [ ] If `.github/workflows/` changed, actions are pinned to full-length commit SHAs

## Verification
<!-- Paste the commands you ran and their real outcomes. -->
- [ ] `cd frontend && npm run typecheck && npm run lint && npm test`
- [ ] `cd backend && uv run pytest`
- [ ] `cd backend/ml && uv run ruff check sanket_ml && uv run pytest` (if ML changed)
- [ ] Manual / browser verification (attach screenshots for UI changes)

## Related issues / notes
<!-- Closes #... -->

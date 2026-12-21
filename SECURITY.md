# Security Policy

## Reporting a Vulnerability

**Please do not report security vulnerabilities in public GitHub issues, discussions, or pull requests.**

Use GitHub's private reporting channel instead:

- Open a private report at **https://github.com/Sanket-Project/Sanket/security/advisories/new**

Include as much detail as possible:
- A clear description of the issue and potential impact
- Steps or a minimal proof of concept to reproduce it
- Affected area (backend API, RLS/tenant isolation, ML inference, frontend, CI/CD, or deployment config)

We aim to acknowledge reports promptly, investigate root causes, and coordinate a fix before public disclosure.

## Supported Versions

Only the latest state of the `main` branch receives security updates.

## Automated Security Controls

This repository enforces:
- **Secret scanning & push protection** plus full-history `gitleaks` scanning in CI
- **CodeQL** static analysis for JavaScript/TypeScript
- **Bandit** and Ruff `S` checks for Python
- **Dependency auditing** via `pip-audit`, `npm audit`, and Dependabot
- **Container vulnerability gates** via Trivy (blocking fixable `HIGH` and `CRITICAL` CVEs) and SPDX SBOM generation
- **Signed multi-arch images** via Sigstore `cosign`
- **SHA-pinned GitHub Actions** enforced across all workflows

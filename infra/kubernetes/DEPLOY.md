> **Reference deployment only.** Production targets Oracle Compose. See
> [Oracle deployment](../../docs/deploy/oracle-free-tier.md). This Kubernetes
> and AWS backup configuration requires a separate environment, tested recovery
> and a PostgreSQL 16 image containing pgvector and Barman. Replace the reference
> cron image with the same verified digest used by the cluster. Render app
> images through the release workflow. Provision a separate platform read
> credential in sanket-platform-db-url before deployment.

# Sanket GKE releases

GitHub Actions builds linux/amd64 backend, frontend and ML images, scans them locally with Trivy, and publishes digest receipts only after the scan passes. Both forecast workers reuse the application images. The deploy workflow accepts a successful build from this repository and applies the recorded digests. Staging follows successful default-branch push builds. Production is a manual dispatch with reviewed GitHub environment protection and live-change authorization.

## Target setup

- Create the `staging` and `production` GitHub environments before enabling release automation. Configure required production reviewers and restrict production deployment refs to the approved release refs.
- Grant this repository's `GITHUB_TOKEN` package write access to the existing `backend`, `frontend` and `ml-api` GHCR packages via each package's Actions access settings. Workflow permissions and the OCI source label establish the repository association for new packages. For existing packages, an organization administrator must grant access. Provision `ghcr-pull` through the target's managed secret system for private images and bind it to the namespace service accounts before deployment.
- Configure environment-scoped GKE Workload Identity Federation using separate deployment identities for staging and production. Limit each identity's Kubernetes RBAC to its namespace and the resource reads the preflight needs. Avoid persistent cloud service-account key files in CI.
- Provide the GKE cluster, namespace, CloudNativePG and pgvector-enabled PostgreSQL, Prometheus operator and ingress prerequisites before deploying. Verify the CNPG primary and pooler are ready. Review any operator namespace or cluster-specific DNS network policy differences in an authorized staging environment.
- Provide a multi-node RWX artifact storage class and check UID/GID 1000 read/write on the artifact volume. The ML runner writes artifacts and inference mounts them read-only. Existing RWO claims cannot be changed in place. Prepare and verify a copy on an approved RWX claim before switching such a target. Keep the original snapshot and claim until rollback is rehearsed.
- Use a separate backing object prefix and access credentials per environment for CNPG backups. Protect WAL and snapshots, rehearse restore in an isolated target, and verify backup/WAL freshness before a release.

Set these variables on each GitHub environment.

| Variables | Value |
| --- | --- |
| `GCP_PROJECT_ID`, `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_SERVICE_ACCOUNT`, `GKE_CLUSTER`, `GKE_LOCATION` | Authorized cluster target and WIF deployment identity |
| `PUBLIC_HOST`, `ARTIFACT_STORAGE_CLASS`, `POSTGRES_IMAGE` | DNS host, verified RWX class and the cluster's compatible PostgreSQL/pgvector digest reference |
| `BACKUP_DESTINATION`, `BACKUP_ENDPOINT` | Dedicated `s3://bucket/prefix`; optional HTTPS endpoint for S3-compatible stores |
| `MONITORING_NAMESPACE` | Prometheus namespace. Defaults to `monitoring`. Configure the operator to discover the Sanket PodMonitors |
| `FIREBASE_WEB_API_KEY`, `FIREBASE_PROJECT_ID`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_APP_ID` | Public Firebase web settings. API key and project ID are required and must match the backend Firebase project |
| `MODEL_RELEASE_ENABLED` | Defaults off. Enable when rehearsing or rolling out explicit authorized model promotions |
| `TIMESTRAL_ENABLED` | Defaults off. Set after verifying the terms for the two pinned checkpoints and the build receipt. Use the repository variable `BUILD_TIMESTRAL=true` only for an approved build |

Both frontend deployments share one scanned digest. The environment's public Firebase config is a hashed ConfigMap mounted as `sanket-config.js`. The deployment checks model and image configuration before running migrations.

## Managed secret contract

Use the organization's managed secret sync to supply Kubernetes Secrets. Keep secret values out of Git, runner outputs and operational dashboards. See [template key names](base/secrets.yaml.example).

| Secret | Consumers and settings |
| --- | --- |
| `sanket-db-url` | Backend and forecast worker connect to the transaction pooler as `sanket_app` via `DATABASE_URL`. ML uses `ML_DATABASE_URL` with the same restricted role on the primary. Staging names start with `stg-` |
| `sanket-scheduler-db-url` | API only. `SCHEDULER_DATABASE_URL` connects as the discovery-only `sanket_scheduler` role (created by migration 0040, no password until you set one) through the transaction pooler. The leader's background loops use it to list tenant IDs; production refuses tenant discovery without it and the deploy stops until this secret exists. Steps: [production deployment §3C](../../docs/production-deployment.md#c-give-the-scheduler-discovery-role-its-own-login) |
| `sanket-platform-db-url` | API only. `PLATFORM_DATABASE_URL` connects as the read-only `sanket_platform_read` role (created by migration 0044/0047) for the Platform Admin Console's cross-customer reads; production refuses to boot without it |
| `sanket-migration-db-url` | Migration Job only. `MIGRATION_DATABASE_URL` uses the separately authorized migration role on the primary |
| `sanket-redis` | `REDIS_URL`, `REDIS_PASSWORD`, `redis.conf` share a managed password. Use the environment's Redis service on DB 0. Redis persists AOF on its claim with a no-eviction policy |
| `sanket-secrets` | API and forecast worker signing, ML service bearer and integration keys. API also needs the protected ops health token |
| `sanket-metrics` | API bearer token for the Prometheus PodMonitor |
| `sanket-model-release` | Signing key for the ML runner and signature validation in the private ML API |
| `sanket-firebase` | Backend Firebase project ID and either authorized workload identity or a managed mounted credential. Use the same project as the public web config |

Check application and ML live DB connections report non-superuser, non-BYPASSRLS roles and prove the tenant boundary with two scoped queries before accepting staging. The migration role must have the schema privileges required by the full migration chain. Keep it out of API, worker, and frontend pods.

## Canary and rollback

1. Record the successful build run, repository commit and all three image digests. Record the target, database migration head before release, and authorized staging data source. Archive the image receipts alongside release evidence before GitHub artifact retention expires.
2. Rehearse restoring the backup into a separate database and test scoped reads there. Approve initial data and network policy changes in staging first. Apply the forward migration Job, wait for rollout of the API, ML, workers, frontend and Redis, and verify API SHA and dependency smoke checks.
3. Sign in to one approved staging workspace. Verify role denials, data availability and date windows, training/evaluation retry, gate outcome, promotion, native/calibrated lineage, forecast refresh, decisions, purchase order draft and CSV audit. Use agreed bounds for p95 model latency and queue backlog. Record upload behavior at the configured API limits. Stop on an unverified gate, unacceptable load, or insufficient tenant evidence.
4. Interrupt the release worker during a staging job and confirm it becomes retryable, completes once after retry, and retains the recorded attempt history. Exercise the fallback by rolling back to Chronos-2 and refreshing forecasts. Confirm no model promotion leaks into another tenant.
5. Run the production workflow from an approved ref with the same successful image build run and live-change authorization. Record the deployed SHA/digests and repeat the smoke checks. Enable tenant models individually with matching holdout evidence and authorized actions.
6. To roll back a tenant model, use owner-authorized **Roll back** in Release admin. Record the previous version, new version or native fallback, and fresh forecast lineage. To roll back application images, dispatch `deploy` with the previous verified build run and `rollback=true` only after confirming the current schema and worker/config contracts are compatible. This changes the application image digests and leaves PostgreSQL and its migrations intact. Verify all rollouts again. Use the tested database recovery procedure in a separate environment if schema or data recovery is required.

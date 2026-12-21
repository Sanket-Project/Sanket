# SANKET Operations Playbook

> **Active deployment target:** Oracle Cloud Infrastructure (OCI) VM (`infra/oracle/compose.yml`, guide: [`docs/deploy/oracle-free-tier.md`](deploy/oracle-free-tier.md)). The Kubernetes/GKE references below are retained as future/reference architecture.
>
> **Incident response:** See [`docs/INCIDENT_RESPONSE.md`](INCIDENT_RESPONSE.md) for SEV1–SEV4 SLAs, escalation, customer status updates, and 72-hour breach reporting.

## Deploying a release

For **Oracle Cloud (active)**: push commits through CI (`backend-ci`, `frontend-ci`, `ml-ci`, `security`), wait for `build-images` to push digest-pinned multi-arch images to GHCR, then trigger **Actions > `deploy-oracle`** with the build run ID and approve the `production` environment.

For **GKE (reference only)**: apply the [GKE canary and rollback runbook](../infra/kubernetes/DEPLOY.md) using the same build run and its immutable digests for staging and production.

## Running migrations

The release pipeline runs Alembic using the dedicated migration Job and its
managed `MIGRATION_DATABASE_URL`. For a local rehearsal, supply the disposable
restore database's migration URL through the local test environment.

Always run migrations *before* deploying app code that depends on the new schema.
Use the expand-then-contract pattern:

1. Add nullable column.
2. Deploy code that writes to it.
3. Backfill in batch.
4. Deploy code that requires it non-null.
5. Migration that adds the NOT NULL constraint.

## Onboarding a new tenant

```sql
INSERT INTO tenants (slug, display_name, tier, status, industry)
VALUES ('acme-co', 'Acme Co', 'scale', 'active', 'fashion');

-- Owner user (trg_users_inherit_industry stamps active_industry from the workspace)
INSERT INTO users (tenant_id, email, password_hash, full_name, role)
VALUES (
  (SELECT id FROM tenants WHERE slug='acme-co'),
  'founder@acme.co',
  '<argon2id hash from passlib>',
  'Jane Founder',
  'owner'
);
```

Native Chronos-2 serves forecasts until a workspace owner promotes an eligible
tenant artifact.

## Training a tenant's models

Use **Release admin** under **Settings > Administration** (`/workspace/admin` redirects there). Owners and admins may queue a
scoped training or evaluation job. Only a workspace owner may promote a
verified candidate or roll back the active version. Record the immutable
version and forecast lineage with the release evidence.

For a disposable local rehearsal, configure a local signing key and opt in to
the Compose `model-release` profile. Use the current migration head and the
RLS-constrained application role.

## Scaling

| Service | Bottleneck | Knob |
|---------|------------|------|
| backend | CPU (auth, JSON) | HPA on CPU (set to 70%) |
| ml-api | CPU (Chronos inference) | HPA on CPU (75%); add GPU node pool for production scale |
| postgres | Connections / IO | Scale up vertically; add read replica + route reads via SQLAlchemy `Engine` URLs |
| frontend | Bandwidth | CDN in front of the Ingress |

## Backup & restore

Use the CloudNativePG backup and WAL stream for point-in-time recovery.
Rehearse with an isolated target and an approved restore role. Preserve globals,
roles and grants along with a logical backup. Verify the restored Alembic head,
table counts and tenant isolation as `sanket_app`, then run the planning smoke
checks. Record the target time, elapsed restore time and evidence.

Snapshot the shared `ml-artifacts` volume independently. Preserve the signing
key securely, verify the restored manifests, and compare each active DB pointer
with the restored artifact. Use the native Chronos-2 fallback if a version is
ineligible or unavailable.

## Secrets rotation

```bash
# Generate new JWT secret
NEW=$(openssl rand -hex 32)
kubectl -n sanket patch secret sanket-secrets \
  -p "{\"data\":{\"JWT_SECRET\":\"$(echo -n $NEW | base64)\"}}"
kubectl -n sanket rollout restart deployment/backend
# Existing access tokens become invalid; clients use refresh tokens to re-establish.
```

For DB password rotation, use the `ALTER ROLE ... PASSWORD` then secret-patch
sequence — see `RUNBOOK.md` for the no-downtime variant.

## Cost controls

- Inference and training run in separate deployments with CPU and memory limits.
  The release worker accepts one job at a time.
- The ML image includes the pinned Chronos-2 checkpoint. Optional Timestral
  builds include their pinned checkpoints when the deployment terms permit use.
- Watch `/ready`, CPU, pool saturation and release queue backlog through
  authenticated operational telemetry before changing replicas or limits.

### Workspace permissions

Owners and admins manage connections, issue push tokens, start syncs, view invitations
and change the industry profile. These actions require a fresh database role check.
Sending management reports to an external address requires the same check because
the attachment can disclose workspace data. Analysts can preview reports, import
files into their workspace and manage shortage rules as part of daily planning.
Viewers cannot perform these writes. Provider callbacks use their own signature or
push token, independent of workspace sessions.

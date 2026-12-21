# Running SANKET on Oracle Cloud's free tier

This is the owner's guide. It covers the steps only you can take: accounts,
payment decisions, keys and approvals. Claude does the rest over SSH once
the VM exists. The design is in
`docs/superpowers/specs/2026-12-16-oracle-free-hosting-design.md`, and what to
do when something breaks is in `docs/RUNBOOK.md` (section "Oracle VM").

What you end up with:

- One Ampere A1 VM (2 OCPU, 12 GB, arm64) runs the whole product with Docker
  Compose: Caddy (HTTPS), the frontend, the API and its worker, the ML API,
  Postgres and Redis.
- An optional second ARM64 A1 VM keeps a TLS-protected streaming copy.
- Encrypted nightly backups go to Object Storage, and a restore drill runs
  every Sunday.
- UptimeRobot, Healthchecks.io and (optionally) Sentry email you when
  something is wrong.

Keep a password manager open throughout. Several steps produce a secret that
exists only once.

## 1. Oracle account, and the Pay As You Go decision

1. Sign up at oracle.com/cloud/free. Pick your **home region** carefully: the
   Always Free compute lives there and cannot move. Choose one close to your
   customers (for India, Mumbai or Hyderabad).
2. **Decide on Pay As You Go.** Oracle reclaims Always Free VMs that look idle
   for 7 days (CPU, network and memory all under 20% at the 95th percentile).
   A quiet SANKET can look idle. Upgrading the account to Pay As You Go stops
   the reclaiming, and Always Free resources stay free. It needs a card.
   - To upgrade: Console menu > **Billing & Cost Management** > **Upgrade and
     Manage Payment** > Pay As You Go.
   - Then guard against surprises: **Billing & Cost Management** > **Budgets**
     > **Create Budget**. Set the target to the whole tenancy, the amount to
     a token sum (for example ₹100), and an alert rule at 1% of **actual**
     spend, emailing you. Anything above zero means something is not free;
     the email tells you within a day.
   - If you stay on the free account instead, the VM may be stopped after a
     quiet week. The backups and the standby are what protect the data then
     (`docs/RUNBOOK.md`).

## 2. The two VMs

### The main VM (Ampere A1)

1. Console menu > **Compute** > **Instances** > **Create instance**.
2. Name: `sanket`.
3. **Image**: Change image > Canonical Ubuntu > **24.04** (not "Minimal").
4. **Shape**: Change shape > Ampere > **VM.Standard.A1.Flex**, 2 OCPUs and
   12 GB memory.
5. **Networking**: create a new virtual cloud network with a public subnet,
   and keep "Assign a public IPv4 address" on.
6. **SSH keys**: paste the public key Claude gives you (one line beginning
   `ssh-ed25519`). Never paste a private key anywhere.
7. **Boot volume**: 100 GB (the free allowance is 200 GB in total, and the
   standby VM needs some of it).
8. Create. If it fails with **Out of host capacity**, that region has no
   free Ampere room right now. Try another availability domain in the same
   form, or try again in a few hours. It usually succeeds within a day.

Note the VM's **public IP address** and its **private IP address**, both on
the instance's page.

### Open the web ports

On the instance page: the subnet link > the **Default Security List** >
**Add Ingress Rules**, twice:

| Source CIDR | Protocol | Destination port |
|---|---|---|
| `0.0.0.0/0` | TCP | 80 |
| `0.0.0.0/0` | TCP | 443 |

SSH (22) is already open. Nothing else should be.

### Optional standby (matching ARM64 A1)

1. **Create instance** again. Name: `sanket-standby`.
2. Image: Canonical Ubuntu 24.04. Shape: **VM.Standard.A1.Flex** with at least
   1 OCPU, 2 GB RAM and space for the entire database plus WAL. Check quota and
   billing first. Without matching ARM capacity use nightly backup recovery only.
   Never stream physical WAL to an AMD VM.
3. Networking: the **same** virtual cloud network and subnet as `sanket`.
4. The same SSH public key.
5. Note its **private IP address**.
6. In the security list, add one more ingress rule: source
   `<the standby's private IP>/32`, TCP, port **5432**. This lets the standby
   copy the database over the private network. Never use `0.0.0.0/0` for
   5432.

Follow the certificate installation and replication steps (`docs/RUNBOOK.md`, "Standby: setting it
up").

## 3. Offsite backups and recovery keys

Generate the key on a separate, hardened recovery host. Escrow a second copy offline, protect both and prove recovery before retiring existing credentials. Never upload the private key to the application VM. With a legacy VM, escrow and verify its existing key first, switch to a new recipient, test restoration of both generations, then retire the old on-host identity and customer secret key. Disable the old on-host schedule with `sudo systemctl disable --now sanket-drill.timer`.

```bash
umask 077
age-keygen -o backup.agekey
age-keygen -y backup.agekey > backup.agekey.pub
ssh "$VM" 'sudo -u sanket tee /opt/sanket/secrets/backup.agekey.pub >/dev/null' < backup.agekey.pub
```

Use a dedicated private bucket in a dedicated compartment. [OCI versioning](https://docs.oracle.com/en-us/iaas/Content/Object/Tasks/usingversioning.htm) and active retention rules are mutually exclusive. Choose retention on the primary and use a second versioned bucket for independent copies from the recovery account. Run these as the storage owner for **new buckets only**. Lifecycle put replaces the policy. Review cost, legal holds and restore objectives first.

```bash
oci os bucket create -c "$COMPARTMENT_OCID" --name sanket-backups --public-access-type NoPublicAccess
oci os retention-rule create -bn sanket-backups --display-name recovery-window --time-amount 30 --time-unit DAYS
oci os bucket create -c "$COMPARTMENT_OCID" --name sanket-versions --versioning Enabled --public-access-type NoPublicAccess
oci os object-lifecycle-policy put -bn sanket-backups --items '[
 {"name":"daily","action":"DELETE","target":"objects","isEnabled":true,"timeAmount":31,"timeUnit":"DAYS","objectNameFilter":{"inclusionPrefixes":["daily/","artifacts/"]}},
 {"name":"monthly","action":"DELETE","target":"objects","isEnabled":true,"timeAmount":366,"timeUnit":"DAYS","objectNameFilter":{"inclusionPrefixes":["monthly/"]}}]'
```

Create dynamic group SanketBackupVM with rule `instance.id = '<primary-instance-ocid>'`. Substitute compartment and region in these [IAM policies](https://docs.oracle.com/en-us/iaas/Content/Identity/Reference/objectstoragepolicyreference.htm) before setting [lifecycle](https://docs.oracle.com/en-us/iaas/Content/Object/Tasks/usinglifecyclepolicies.htm).

```text
Allow dynamic-group SanketBackupVM to manage objects in compartment BackupVault where all {target.bucket.name='sanket-backups', any {request.permission='OBJECT_CREATE', request.permission='OBJECT_INSPECT'}}
Allow service objectstorage-ap-mumbai-1 to manage object-family in compartment BackupVault where any {request.permission='BUCKET_INSPECT', request.permission='BUCKET_READ', request.permission='OBJECT_INSPECT', request.permission='OBJECT_DELETE'}
Allow group RecoveryOperators to read objects in compartment BackupVault where target.bucket.name='sanket-backups'
Allow group RecoveryOperators to manage objects in compartment BackupVault where all {target.bucket.name='sanket-versions', any {request.permission='OBJECT_CREATE', request.permission='OBJECT_INSPECT'}}
```

Install [rclone with the native Oracle backend](https://rclone.org/oracleobjectstorage/). Check `rclone help backend oracleobjectstorage`. Use mode 0600 for /opt/sanket/secrets/rclone.conf and set RCLONE_REMOTE=oci:sanket-backups. The upload principal can inspect names and create new objects only. Keep each encrypted file below 5 GiB. Multipart commits need read and overwrite permissions and must fail under this policy. Monitor size and provision an isolated transfer service before reaching the limit.

```ini
[oci]
type = oracleobjectstorage
provider = instance_principal_auth
namespace = <namespace>
compartment = <compartment-ocid>
region = ap-mumbai-1
no_check_bucket = true
upload_cutoff = 5Gi
```

On the isolated recovery host install Docker, age and rclone, the same scripts in /opt/sanket/bin and the drill units. Use a separate read-only principal for drills. Set RCLONE_REMOTE, HC_DRILL_URL, BACKUP_IDENTITY_FILE=/opt/sanket/secrets/backup.agekey and DRILL_POSTGRES_IMAGE to the exact pinned pg16 image in compose.yml in the private recovery environment. Create /opt/sanket/backups mode 0700 owned by sanket. Run `sudo -u sanket /opt/sanket/bin/restore-drill.sh` then `sudo systemctl enable --now sanket-drill.timer`. Schedule `rclone copy oci:sanket-backups oci:sanket-versions --immutable` separately with the recovery operator principal and govern expiry of versioned copies independently.

## 4. Firebase (sign-in)

Production refuses to start without Firebase.

1. console.firebase.google.com > **Add project**. Name it `sanket` (or your
   brand). Google Analytics is not needed.
2. **Build** > **Authentication** > **Get started**. In **Sign-in method**,
   enable **Email/Password** and **Google**.
3. **Authentication** > **Settings** > **Authorized domains** > **Add
   domain**: your site's domain from step 5.
4. **Switch off sign-up from the browser.** SANKET creates accounts itself
   (invites), so nobody should be able to create a Firebase user directly.
   This needs Identity Platform: **Authentication** > **Settings** > upgrade
   to Firebase Authentication with Identity Platform (it needs a billing
   account but is free under 50,000 monthly users). Then, under **Settings**
   > **User actions**, untick **Enable create (sign-up)**.
   While there, enable **Multi-factor authentication** with **TOTP**: the
   platform admin console requires it in production.
5. **Project settings** (gear icon) > **General** > **Your apps** > add a
   **Web** app named `sanket-web`. From the config it shows, give Claude
   `apiKey`, `authDomain`, `projectId` and `appId`. These are public by design:
   they end up in every visitor's browser.
6. **Project settings** > **Service accounts** > **Generate new private
   key**. This downloads a JSON file. It is a real secret. Hand it to Claude
   using `sudo install -o sanket -g 1000 -m 0640 /secure/firebase.json /opt/sanket/secrets/firebase.json`.
   Keep the secrets directory mode 0700. The API and worker use container group
   1000. After checking the mounted file in both containers, delete the downloaded copy
   (or keep it only in your password manager).

## 5. The site's name

Either:

- **A domain you own.** At your DNS provider, add an `A` record for the name
  you want (for example `app.yourbrand.in`) pointing to the main VM's public
  IP. Caddy gets the HTTPS certificate by itself once the record resolves.
- **No domain yet.** Use `<public-ip-with-dashes>.sslip.io`, for example
  `140-238-1-2.sslip.io`. It resolves to your IP with no setup. You can move
  to a real domain later; customers' bookmarks would change, so do it early.

Add whichever you choose to Firebase's authorized domains (step 4.3).

## 6. Alerts

All three are free. Each sends email to the address on its account, never
from the repo.

### UptimeRobot (is the site up?)

uptimerobot.com > **Add New Monitor**:

- Type: **HTTPS**.
- URL: `https://<your domain>/api/v1/health`.
- Interval: 5 minutes. Alert contact: your email.

### Healthchecks.io (did the jobs on the VM run?)

healthchecks.io > create a project `sanket`, then four checks. Set each
one's schedule to **Cron**, with time zone **Asia/Kolkata**:

| Check | Cron | Grace time | Goes into `.env` as |
|---|---|---|---|
| backup | `0 2 * * *` | 2 hours | `HC_BACKUP_URL` |
| drill | `0 4 * * 0` | 6 hours | `HC_DRILL_URL` |
| partitions | `0 3 * * *` | 2 hours | `HC_PARTITIONS_URL` |
| watchdog | `*/2 * * * *` | 10 minutes | `HC_WATCHDOG_URL` |

Record each check's **ping URL** (`https://hc-ping.com/…`) in `/opt/sanket/.env`. Anyone holding
a ping URL can mark the check as passing, so treat them as secrets.

### Sentry (optional: what failed, with the stack trace)

sentry.io > create a project, platform **FastAPI**. Copy its **DSN** and set
`SENTRY_DSN` (and `ML_SENTRY_DSN` for ML services) in `/opt/sanket/.env`. The API, its worker and the ML API then report
errors to it. They send no personal data: no user identity, cookies, headers,
bodies, query strings, SQL parameters or local variables, and secrets are
redacted the same way as in the logs (`backend/app/core/error_tracking.py`).

## 7. Deploying from GitHub

After the first operator-run deploy over SSH, releases go through the
`deploy-oracle` workflow. It runs only when you start it, and only after you
approve it.

1. **A deploy key.** On your own machine:

   ```bash
   ssh-keygen -t ed25519 -f sanket-deploy -N "" -C sanket-deploy
   ```

   Add `sanket-deploy.pub` to the VM's `ubuntu` user `~/.ssh/authorized_keys`. Keep
   `sanket-deploy` (the private key) for step 3, then delete the local copy.

2. **The VM's host key**, so GitHub never connects to an impostor. Read it on
   the VM with `ssh-keyscan -t ed25519 <public-ip>` (verifying against the console fingerprint) and record one line of the form
   `<public-ip> ssh-ed25519 AAAA…`.

3. GitHub > the repository > **Settings** > **Environments** > **New
   environment** > `production`:
   - **Required reviewers**: add yourself. The workflow refuses to run without
     one, because your approval is what releases the key.
   - **Deployment branches and tags**: Selected branches > `main`.
   - **Environment secrets**:

     | Name | Value |
     |---|---|
     | `ORACLE_HOST` | the main VM's public IP |
     | `ORACLE_USER` | `ubuntu` |
     | `ORACLE_SSH_KEY` | the whole contents of `sanket-deploy` |
     | `ORACLE_KNOWN_HOSTS` | the line from step 2 |

4. **Image access.** `build-images` pushes `ghcr.io/<owner>/backend`,
   `ml-api` and `frontend`. Either make the three packages public (GitHub >
   your profile > **Packages** > each package > **Package settings** >
   **Change visibility** > Public; they contain only what is in this public
   repository), or configure a read-only GHCR pull login on the VM.

To release: wait for the `build-images` run on `main` to go green and note
its run number (the digits at the end of the run's URL). Then **Actions** >
**deploy-oracle** > **Run workflow**, enter the number, and approve the
deployment when GitHub asks. The workflow:

- checks that `backend-ci`, `frontend-ci`, `ml-ci`, and `security` succeeded on that commit and that `build-images` produced scanned images by digest;
- copies that commit's scripts and SQL to the VM;
- runs `deploy.sh`, which snapshots the database (`.dump.age`), migrates, starts the new
  release, and rolls back to the previous one if it is not healthy within 15
  minutes (`HEALTH_TIMEOUT_S=900`).

## Operator Run Order Once the VM Exists

1. `sudo bash bootstrap.sh <domain>` on the VM: Docker, firewall, swap, log
   limits, security updates, the `sanket` service user, `/opt/sanket`, the
   systemd timers, and a `.env` full of generated secrets.
2. Fill in your values (Firebase, backups, alerts) and install
   `secrets/firebase.json` (mode `640`, group `1000`) and `secrets/rclone.conf` (if not using Instance Principal).
3. Run the first `deploy.sh`, then complete a signed-in walk through every page (and create the first operator with `python -m app.scripts.platform_admin`).
4. Trigger a real backup (`sanket-backup.service`), run an off-box restore drill, send a test alert through Alertmanager/UptimeRobot, and verify `watchdog.sh`.

## Local Developer Onboarding

For local development without Oracle Cloud:
- Backend: `cd backend && uv sync --frozen --extra dev && uv run pytest` (Docker required for Testcontainers PostgreSQL/RLS suites).
- Frontend: `cd frontend && npm ci && npm run typecheck && npm run lint && npm test`.
- Full local stack: `cp .env.example .env && docker compose up -d --build` (UI on `http://localhost:8080`, Grafana on `http://localhost:3005`).
5. The standby, and a promotion rehearsal on a copy.

Copies of `/opt/sanket/.env` and `/opt/sanket/secrets/` belong in your
password manager too. They are what rebuilding a lost VM needs
(`docs/RUNBOOK.md`, "Full restore onto a fresh VM").

### Database capacity

The two API processes each use up to six app connections, one scheduler and
two platform connections. The forecast worker uses six app connections only.
One ML process shares five connections across all inference and data paths.
Two concurrent forecasts can each hold a session lock and read on another
connection. Connect ML directly to PostgreSQL because transaction pooling
cannot preserve session locks. The optional release worker and its single
training subprocess each have a separate three-connection cap.

That totals 29 connections during normal service and 35 including training.
PostgreSQL allows 60, reserves three for superusers and leaves 22 for other
clients at peak, including monitoring, maintenance, backups and replication.
Recalculate before increasing process counts or inference concurrency.

### Training capacity

Leave the model-release profile off on the 12 GB host. The full inference
service and training together exceed its memory budget. The release command
checks host MemTotal at startup and refuses undersized hosts. Use a separate
training host or provision at least 16 GiB and recheck headroom before enabling
that profile. The watchdog alerts on PostgreSQL failures without restarting
it. It waits 15 minutes between restart attempts for each other service.

### Monitoring and alert delivery

After database startup run `sudo -u sanket -H /opt/sanket/bin/enable-monitoring.sh` and supply an HTTPS Alertmanager-compatible webhook at the hidden prompt. On upgrades add `PG_EXPORTER_PASSWORD` (generate with `openssl rand -hex 32`) to the private environment first. The monitor login has pg_monitor and a two-connection cap. Keep secrets/ mode 0700. Run the profile only with adequate RAM and leave training off. Tunnel ports 9090, 9093 and 3005 over SSH. Check all six targets and verify receipt and resolution of a test alert with on-call. Keep external dead-man checks enabled for host loss. The local Compose stack reads the webhook from ALERT_WEBHOOK_FILE, default ./secrets/alert_webhook, readable by UID 65534. In the Kubernetes reference install Prometheus Operator with AlertmanagerConfig selection for sanket, provide sanket-alerts key url, and include namespace=sanket on alerts.

### Staging and rollback

Rehearse on a separate A1 VM and isolated network with its own DNS, Firebase project, database, bucket and keys. Copy the workflow to a staging-only deployment target, changing the production environment name and reviewer API path together. Configure the same protections and use the same receipts. Use an additional Compose file with `-f compose.staging.yml` for staging resource limits, keeping authentication enabled. Never attach production volumes. Budget for PAYG capacity and set spending alerts. A single Always Free host is a single point of failure. Restarts interrupt requests. Plan hours to rebuild and restore with up to 24 hours of nightly data loss, or minutes of loss with a healthy monitored standby. Measure both in drills.

To roll back, verify schema compatibility and supply the **previous** successful build run ID to `gh workflow run deploy-oracle.yml -f build_run_id="$PREVIOUS_RUN_ID" -f rollback=true`. Approval confirms the current schema will stay in place. The VM compares all three digests under lock and skips migrations and script replacement. If receipts expired or the schema is incompatible, ship a forward fix. For private repositories verify environment protection and administration read access for the reviewer check, plus ARM runner availability or a self-hosted ARM runner before switching visibility.

### Restore model volumes

Use an isolated recovery host to inspect the weekly encrypted archive after restoring the database. Keep the signing key separate. Select a trusted release and verify its inventory and signatures before serving. Restore only into new empty staging volumes, then switch the stopped stack's volume mappings after validation. Retain the originals for rollback.

```bash
set -euo pipefail
docker volume create recovered_artifacts
docker volume create recovered_mlruns
age -d -i "$BACKUP_IDENTITY_FILE" "$ARCHIVE" | docker run --rm -i --network none --read-only -v recovered_artifacts:/data/artifacts -v recovered_mlruns:/data/mlruns "$PG_IMAGE" sh -ec 'test -z "$(ls -A /data/artifacts)" && test -z "$(ls -A /data/mlruns)" || exit 1
tar -C /data -xf - artifacts mlruns'
```

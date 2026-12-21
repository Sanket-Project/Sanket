# Incident Response Plan — SANKET

This document defines severities, response SLAs, escalation paths, status communications, breach notification, and postmortem standards for SANKET production operations. Keep it linked from [RUNBOOK.md](RUNBOOK.md).

## 1. Severity Levels & Response SLAs

| Severity | Definition | Initial Acknowledgement | Update Cadence | Target Resolution |
| --- | --- | --- | --- | --- |
| **SEV1 — Critical** | Full outage, active data loss/corruption, confirmed or suspected cross-tenant/security breach, credential leak, or unrecoverable primary DB. | **15 minutes** | Every 30 minutes | As fast as safely possible (target <= 4 hours) |
| **SEV2 — High** | Major feature broken for multiple customers (sign-in, forecasting, uploads, `/admin` console), primary unhealthy with failover pending, or severe latency/5xx spike. | **30 minutes** | Every 60 minutes | <= 8 hours |
| **SEV3 — Medium** | Single-customer degradation, non-critical connector/integration error, backup warning > 28h, or monitoring/alert delivery failure. | **4 business hours** | Daily | <= 3 business days |
| **SEV4 — Low** | Cosmetic UI defect, minor doc drift, low-risk backlog item with workaround. | **Next business day** | As resolved | Planned release |

## 2. Roles During an Incident

Even on a small team, assign roles explicitly at the start of any SEV1/SEV2 (one person may hold multiple roles temporarily):
- **Incident Commander (IC):** Coordinates response, tracks timeline, approves risky actions (failover, rollback, force-logout).
- **Operations Lead:** Executes commands on OCI VM / GitHub Actions / database.
- **Communications Lead:** Updates internal stakeholders, affected customers, and regulators if required.

Fill in actual named contacts and backup escalation details in your private ops vault (do **not** commit personal phone numbers to git):

| Role | Primary | Backup | Escalation Channel |
| --- | --- | --- | --- |
| On-call Owner / IC | `<SET IN PRIVATE OPS VAULT>` | `<SET IN PRIVATE OPS VAULT>` | `<Slack / Pager / Phone>` |
| Security & Privacy Lead | `<SET IN PRIVATE OPS VAULT>` | `<SET IN PRIVATE OPS VAULT>` | `<security@...>` |
| Legal / Compliance Counsel | `<SET IN PRIVATE OPS VAULT>` | `<SET IN PRIVATE OPS VAULT>` | `<legal@...>` |

## 3. Incident Lifecycle

1. **Detect & Declare:** Alert arrives via Alertmanager, Healthchecks.io, UptimeRobot, Sentry, or customer report. Declare severity and open a timestamped incident log.
2. **Triage & Contain:** Check `/livez`, `/api/v1/health`, `/health/detailed` (with `X-Internal-Token`), `docker compose ps`, and logs. Contain blast radius first (rotate leaked keys, revoke sessions, block offending IPs, pause broken connectors, roll back bad deploy via `deploy-oracle.yml` `rollback=true`).
3. **Mitigate & Verify:** Follow the matching playbook in [RUNBOOK.md](RUNBOOK.md). Never restore over a primary without first capturing an encrypted `pre-restore-*.dump.age` snapshot. Confirm recovery across smoke tests and error rates.
4. **Communicate:** Publish concise, plain-English updates (what is affected, when it started in UTC, what customers should do, next update time). Never fabricate root causes before evidence is verified.
5. **Resolve & Close:** Confirm metrics stable for at least 30 minutes before declaring resolved. Schedule a blameless postmortem within 48 hours for SEV1/SEV2.

## 4. Security Breach & 72-Hour Regulatory Notification (GDPR Art. 33 / 34)

If personal data or tenant boundaries are potentially compromised:
1. **Immediate (<= 1 hour):** Isolate affected host/keys, rotate secrets (`JWT_SECRET`, `ML_SERVICE_TOKEN`, `INTEGRATION_ENCRYPTION_KEY`, `METRICS_TOKEN`, `OPS_HEALTH_TOKEN`, DB passwords, Firebase service account), preserve logs/audit trails without overwriting evidence.
2. **Assessment (<= 24 hours):** Confirm whether personal data was accessed/exfiltrated, which tenants/data categories/record counts were affected, and the attack vector. Engage Legal / Compliance Counsel.
3. **Supervisory Authority Notification (<= 72 hours of awareness):** Under GDPR Art. 33 (where applicable), notify the relevant supervisory authority with nature of breach, likely consequences, categories/approximate counts, mitigation taken, and contact details (phased notification is permitted if investigation continues).
4. **Customer / Data Subject Notification:** Notify affected workspaces without undue delay (GDPR Art. 34 where high risk to rights/freedoms) with clear steps (e.g., password reset, connector token rotation).

## 5. Customer Status Update Template

```text
Subject: [SEV1/SEV2] SANKET Service Disruption — <short summary>
Status: Investigating | Identified | Monitoring | Resolved
Time (UTC): YYYY-MM-DD HH:MM UTC

Impact: <which features or regions are affected>
Current status: <factual summary of what we know and what we are doing>
Customer action needed: <None | reconnect integration | sign in again>
Next update: YYYY-MM-DD HH:MM UTC
```

## 6. Blameless Postmortem Template

Copy to a private incident archive (never commit customer PII or secret values):

- **Incident ID & Severity:**
- **Date / Duration (UTC):**
- **Customer Impact:** (affected workspaces, failed requests, RPO/RTO actuals)
- **Timeline (UTC):** (detection, ack, mitigation, resolution)
- **Root Cause & Contributing Factors:** (5 Whys, code/config lines)
- **What Worked / What Didn't:**
- **Action Items:** (`Owner`, `Priority`, `Due date`, `Verification test`)

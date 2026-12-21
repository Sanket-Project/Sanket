# Workspace privacy operations

These are technical controls for review by counsel. They do not certify compliance. Record each request, verify the person and workspace, check holds with counsel, assign an owner and track deadlines under [GDPR Articles 12–20](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng/). Treat exports as confidential and use an approved secure delivery channel.

## Account operations

Use the authenticated API below. Store no credentials in shell history. Supply the bearer token through a secure client. All routes are under /api/v1/auth/privacy.

| Method and route | Effect |
| --- | --- |
| GET /export | Signed-in person's profile, consent events and action history as JSON |
| GET /workspace | Owner-only equivalent for the workspace |
| POST /consents | Record an explicit choice, for example `{"purpose":"optional_messages","granted":false,"version":"2026-12"}`. A record alone does not enable any processing. |
| POST /erase | Confirm with `{"confirm":"<tenant UUID>"}`. Removes local credentials and contact details, disables sign-in and preserves an unlinkable replacement email. Owners must transfer ownership or request closure. |
| POST /offboard | Owner confirms the tenant UUID as above and starts a 30-day grace period. Export first. |
| DELETE /offboard | Owner cancels before the deadline. |

Before erasure coordinate Firebase account deletion and session revocation with the verified account owner. Track provider IDs in the restricted case, never a public log. Review other copies such as free-text notes, provider records, integration payloads, support correspondence and ML artifacts. Complete their export or deletion separately. The account export excludes password hashes, tokens, keys and unstructured business records. Pseudonymous identifiers remain personal data when relinking is possible. Maintain an off-box erasure register for replay after a restore.

## Storage and retention

The Redis leader runs daily maintenance with scheduler discovery and transaction-local tenant scope. Review each customer's retention period and any holds before enabling a release. Historical sales, forecasts, tenant trend signals and usage events expire at the configured age. Shared partitions can contain data for different customers. Remove rows by tenant, never drop a populated partition just because one customer has expired. DB operators may retire empty, detached historical partitions after a verified encrypted archive, hold review and restore drill. Check partition bounds and keep current and future partitions intact. Global signals follow a separate platform policy.

At closure, the job clears these four datasets, invitations and integration connections, pseudonymizes members and cancels the workspace. This is a logical closure. Other business tables, signed artifacts and backups require a separate inventory and approved disposal. Keep application and platform audit events append-only. Archive audit evidence to access-controlled, encrypted, immutable storage on the approved schedule. Audit tables are not customer partitions. Counsel must set their lawful retention period and approve any future purge migration. Preserve evidence under legal hold. Do not promise immediate erasure from archives. After restoring a backup, replay the erasure register and recheck access before accepting traffic.

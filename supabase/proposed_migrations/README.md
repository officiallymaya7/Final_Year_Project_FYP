# Proposed migrations (NOT auto-applied)

## Apply this file (primary)

**`APPLY_001_TO_004_PRODUCTION.sql`** — single additive script for production approval.

Impact: RBAC helpers, suspension columns, Free/Pro/Enterprise plans, subscriptions, payments, audit logs, suspended-organizer + event-limit triggers. Does **not** drop legacy `admins`.

## Split sources (same content, for review)

| File | Topic |
|------|--------|
| `001_admin_rbac_helpers_and_suspension.sql` | RBAC + suspension |
| `002_subscription_plans_and_entitlements.sql` | Plans |
| `003_subscriptions_and_payments.sql` | Subs + payments |
| `004_admin_audit_logs.sql` | Audit |
| `005_retire_legacy_admins.sql` | **Later only** — after Auth Super Admin verified |

Also: `SUPER_ADMIN_PROVISIONING.md`, `PRODUCTION_CUTOVER.md`.

Superseded: `001_admin_rbac_and_billing.sql` (do not apply).

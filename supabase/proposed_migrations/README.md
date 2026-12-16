# Proposed migrations (NOT applied)

| Order | File | Purpose |
|------:|------|---------|
| 1 | `001_admin_rbac_helpers_and_suspension.sql` | `is_super_admin()`, suspension columns, privilege-column trigger |
| 2 | `002_subscription_plans_and_entitlements.sql` | Free/Pro/Enterprise catalog + entitlements/limits |
| 3 | `003_subscriptions_and_payments.sql` | Subscriptions, payments, entitlement helper |
| 4 | `004_admin_audit_logs.sql` | Append-oriented audit log + read policy |
| 5 | `005_retire_legacy_admins.sql` | Retire `verify_admin_login` / seed admin **after** Auth cutover |

Also see: `SUPER_ADMIN_PROVISIONING.md`, `PRODUCTION_CUTOVER.md`.

**Do not run** until a verified backup exists and you approve each file.

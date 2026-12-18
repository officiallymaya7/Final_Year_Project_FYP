# Production cutover (manual)

Backup waived by owner. Still require explicit SQL + deploy approval.

1. Apply `APPLY_001_TO_004_PRODUCTION.sql` in Supabase SQL Editor.
2. Provision Super Admin (`SUPER_ADMIN_PROVISIONING.md`).
3. Deploy functions: `admin-stats`, `admin-list`, `admin-account`, `admin-billing`, `admin-login`.
4. Deploy frontend from `development` when approved.
5. Verify admin/organizer login, 401/403 on admin APIs, suspend blocks event writes.
6. Do **not** apply `005_retire_legacy_admins.sql` until step 5 passes.

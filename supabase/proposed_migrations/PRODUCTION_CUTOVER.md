# Production cutover checklist (manual)

**Blocked until database backup succeeds.**

## 1. Containment (if admin APIs still public)

Set Edge secret `ADMIN_API_CONTAINMENT=fail_closed` **or** disable `admin-stats` / `admin-list` until step 4.

## 2. Apply SQL (approved order)

1. `001_admin_rbac_helpers_and_suspension.sql`
2. `002_subscription_plans_and_entitlements.sql`
3. `003_subscriptions_and_payments.sql`
4. `004_admin_audit_logs.sql`

## 3. Provision Super Admin

Follow `SUPER_ADMIN_PROVISIONING.md` — set Auth **app_metadata**:

```json
{ "role": "super_admin" }
```

Never grant admin via user_metadata or public signup.

## 4. Deploy Edge Functions (local source already hardened)

- `admin-stats` (JWT + app_metadata admin check)
- `admin-list` (JWT + minimized fields + pagination)
- `admin-login` (returns 410 Gone)
- `admin-account` (suspend/reactivate — after 001)

Remove `ADMIN_API_CONTAINMENT` only after smoke tests pass.

## 5. Deploy frontend (development → approved production)

Unified `/auth`, `RequireAdmin`, theme-consistent Super Admin UI.

## 6. Verify

- Organizer login → `/dashboard`
- Super Admin login → `/admin/dashboard`
- Organizer JWT → admin APIs 403
- Anonymous → admin APIs 401
- Legacy `/admin/login` → `/auth`
- No fabricated KPI values; financial modules unavailable until payments webhook writes real rows

## 7. Retire legacy admins (separate approval)

Apply `005_retire_legacy_admins.sql` only after step 6 passes.

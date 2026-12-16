# Super Admin provisioning (manual — requires approval)

**Do not run against production until backup exists and you approve.**

## Create / elevate Super Admin

1. Supabase Dashboard → Authentication → Users → Add user (email + strong password).
2. Edit user → **App metadata**:

```json
{
  "role": "super_admin"
}
```

3. Sign in at `/auth` → expect redirect to `/admin/dashboard`.

## FYP Demo account

```json
{
  "is_demo": true
}
```

Demo users must **not** include `role: "super_admin"`. Mark related `subscriptions` / `payments` with `is_demo = true` so revenue KPIs exclude them.

## Suspend organizer (after migration 001 + admin-account deploy)

Prefer both:

1. Auth Admin API / Dashboard: `app_metadata.account_status = "suspended"`
2. `profiles.account_status = 'suspended'` via `admin-account` Edge Function (service role)

Reactivate by setting both back to `active` / removing suspended status.

Public signup must never write `app_metadata.role`.

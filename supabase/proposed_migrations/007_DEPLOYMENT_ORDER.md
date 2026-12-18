# Migration 007 — safe deployment order & rollback

**Do not apply SQL or deploy until project-owner approval.**  
Preflight already passed. This document is the release checklist only.

## Exact safe order

1. **Deploy Edge Functions first (no DB dependency break for current prod)**  
   Redeploy (or deploy) with the latest code:
   - `manage-qr-credentials`
   - `record-attendance`
   - `issue-certificate`
   - `process-email-jobs`
   - `send-email`
   - `generate-content`  
   These call RPCs that do not exist yet; they already degrade with clear errors until step 2.

2. **Apply SQL: `007_organizer_qr_credentials_and_email_queue.sql`**  
   - Additive only (no DELETE of user rows).  
   - Keeps existing `attendance_owner_*` insert/update policies (soft mode).  
   - Attendance DELETE is not blocked — participant/event cascades stay safe.  
   - Requires `reserve_email_quota` from migration 006 (already present).

3. **Deploy production frontend** from `development` (after owner approval)  
   - Id cards / Design Studio: opaque QR via `manage-qr-credentials`; PNG/PDF/ZIP downloads.  
   - Simplified QrScanPage → `record-attendance`.  
   - EmailAutomation: dry-run default; confirm before live bulk; test-send.  
   - Content Generation: event-grounded Gemini (no fabricated facts).

4. **Smoke test (soft mode)**  
   - ID cards: generate for 2+ participants → unique QR → PNG/PDF/ZIP  
   - Scan printed/phone card with laptop camera → attendance + counts refresh  
   - Manual check-in → certificate eligibility updates  
   - Email: dry-run, then single test-send, then small live batch if approved  
   - AI: exact user query + selected event facts; missing facts asked/marked  
   - Delete a test participant (confirm attendance cascade still works)

5. **Optional final cutover (only after smoke test passes)**  
   Apply `008_attendance_write_cutover.sql` to require service_role for attendance INSERT/UPDATE.  
   Do **not** apply 008 in the same window as 007 if Edge Functions/frontend are not verified.

6. **Email worker**  
   Enable cron → `process-email-jobs` with `PROCESS_EMAIL_JOBS_DRY_RUN=false` only after dry-run batches look correct.  
   Brevo secrets already configured.

## What 007 deliberately does *not* do

- No DROP/TRUNCATE of user data  
- No changes to admin, subscriptions, payments, Enterprise demo entitlements  
- No service_role-only attendance lock (that is 008)  
- No auto-resend of expired `processing` / `uncertain` jobs

## Rollback

### A) After 007, before 008 (preferred rollback window)

1. Redeploy previous Edge Function revisions if new ones misbehave.  
2. Redeploy previous frontend.  
3. SQL rollback is **not** a full reverse migration. Safe manual steps if needed:
   - Disable email worker cron / keep `PROCESS_EMAIL_JOBS_DRY_RUN=true`
   - Stop calling new RPCs from clients
   - New tables (`participant_qr_credentials`, `email_campaigns`, `email_jobs`, `certificate_issuances`) can remain idle; do **not** DROP them without a fresh owner-approved plan
   - To neutralize restrictive campaign/job behavior: pause worker only

### B) After 008 cutover breaks check-in

```sql
-- Emergency unlock attendance writes (owner-approved only)
drop trigger if exists trg_attendance_service_role_write on public.attendance;
-- Then recreate attendance_owner_insert / attendance_owner_update from migration 006
-- (owns_event + qr_checkin entitlement policies).
```

### C) Never do for rollback

- `TRUNCATE` / bulk `DELETE` attendance or participants  
- `db reset` / force-push / drop billing tables  
- Reclaim or force-resend `uncertain` email jobs

## Legacy QR cards

Any previously printed cards with `{participantId,eventId}` or `creavator:…` payloads will fail secure scan after workers enforce opaque tokens. Re-export ID cards / Design Studio outputs after 007 + frontend deploy.

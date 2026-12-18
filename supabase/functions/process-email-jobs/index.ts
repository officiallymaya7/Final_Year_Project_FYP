import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

const BREVO_API_KEY = Deno.env.get("BREVO_API_KEY");
const BREVO_FROM_EMAIL = Deno.env.get("BREVO_FROM_EMAIL");
const BREVO_FROM_NAME = Deno.env.get("BREVO_FROM_NAME") ?? "Creovator";
const CRON_SECRET = Deno.env.get("EMAIL_JOBS_CRON_SECRET");
const BATCH_SIZE = Number(Deno.env.get("EMAIL_JOBS_BATCH_SIZE") ?? "20");
const MAX_ATTEMPTS = Number(Deno.env.get("EMAIL_JOBS_MAX_ATTEMPTS") ?? "5");
const DAILY_SOFT_LIMIT = Number(Deno.env.get("BREVO_DAILY_SOFT_LIMIT") ?? "300");
const FORCE_DRY_RUN = (Deno.env.get("PROCESS_EMAIL_JOBS_DRY_RUN") ?? "true") === "true";
const LEASE_OWNER = Deno.env.get("EMAIL_JOBS_LEASE_OWNER") ?? `worker-${crypto.randomUUID().slice(0, 8)}`;

function unauthorized() {
  return new Response(JSON.stringify({ success: false, error: "Unauthorized" }), {
    status: 401,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function personalize(template: string, vars: Record<string, string>) {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) => vars[key] ?? "");
}

async function sendBrevo(opts: {
  toEmail: string;
  toName?: string | null;
  subject: string;
  html: string;
}) {
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "api-key": BREVO_API_KEY!,
    },
    body: JSON.stringify({
      sender: { email: BREVO_FROM_EMAIL, name: BREVO_FROM_NAME },
      to: [{ email: opts.toEmail, name: opts.toName || undefined }],
      subject: opts.subject,
      htmlContent: opts.html,
    }),
  });
  const text = await res.text();
  let messageId: string | null = null;
  try {
    messageId = JSON.parse(text)?.messageId ?? null;
  } catch {
    /* ignore */
  }
  return {
    ok: res.ok,
    status: res.status,
    messageId,
    errorText: res.ok ? null : text.slice(0, 500),
    ambiguous: res.status >= 500,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const cronHeader = req.headers.get("x-cron-secret") || "";
    if (!CRON_SECRET || cronHeader !== CRON_SECRET) {
      return unauthorized();
    }

    const body = await req.json().catch(() => ({}));
    const dryRun = body?.dryRun === true || FORCE_DRY_RUN === true;

    if (!BREVO_API_KEY || !BREVO_FROM_EMAIL) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "Brevo is not configured (BREVO_API_KEY / BREVO_FROM_EMAIL).",
        }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    const dayStart = new Date();
    dayStart.setUTCHours(0, 0, 0, 0);
    const { count: sentToday } = await supabase
      .from("email_logs")
      .select("id", { count: "exact", head: true })
      .in("status", ["accepted", "sent"])
      .gte("created_at", dayStart.toISOString());

    const remaining = Math.max(0, DAILY_SOFT_LIMIT - (sentToday ?? 0));
    if (remaining <= 0) {
      return new Response(
        JSON.stringify({
          success: true,
          processed: 0,
          skipped: "daily_quota",
          dryRun,
          note: `Account-wide daily soft limit reached (${DAILY_SOFT_LIMIT}).`,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const limit = Math.min(BATCH_SIZE, remaining);
    const { data: jobs, error: claimErr } = await supabase.rpc("claim_email_jobs", {
      p_limit: limit,
      p_lease_owner: LEASE_OWNER,
      p_lease_seconds: 120,
      p_max_attempts: MAX_ATTEMPTS,
    });

    if (claimErr) {
      const missing = /relation|does not exist|function/i.test(claimErr.message || "");
      return new Response(
        JSON.stringify({
          success: false,
          error: missing
            ? "claim_email_jobs unavailable — apply corrected migration 007 first."
            : claimErr.message,
        }),
        { status: missing ? 503 : 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!jobs?.length) {
      return new Response(
        JSON.stringify({ success: true, processed: 0, dryRun }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    let accepted = 0;
    let failed = 0;
    let uncertain = 0;
    let skipped = 0;

    for (const job of jobs) {
      // Duplicate-send protection: if provider_message_id already stored, never resend.
      if (job.provider_message_id) {
        await supabase.rpc("complete_email_job", {
          p_job_id: job.id,
          p_lease_owner: LEASE_OWNER,
          p_provider: job.provider || "brevo",
          p_provider_message_id: job.provider_message_id,
        });
        skipped++;
        continue;
      }

      const vars = {
        name: job.recipient_name || "Participant",
        email: job.recipient_email,
      };
      const subject = personalize(job.subject, vars);
      const bodyText = personalize(job.body, vars);
      const html =
        `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#111827;white-space:pre-wrap;">` +
        bodyText.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") +
        `</div>`;

      if (dryRun) {
        await supabase.rpc("release_email_job_lease", {
          p_job_id: job.id,
          p_lease_owner: LEASE_OWNER,
          p_next_attempt_at: new Date(Date.now() + 60_000).toISOString(),
          p_last_error: "dry_run_skipped_send",
          p_attempt_count: Math.max(0, (job.attempt_count ?? 1) - 1),
        });
        skipped++;
        continue;
      }

      // Account-wide plan quota at SEND time (signature: reserve_email_quota(p_user_id uuid, p_count int) → boolean).
      // Raises on limit; do not send if reservation fails.
      const { data: eventRow, error: eventErr } = await supabase
        .from("events")
        .select("user_id")
        .eq("id", job.event_id)
        .maybeSingle();
      if (eventErr || !eventRow?.user_id) {
        await supabase.rpc("fail_email_job", {
          p_job_id: job.id,
          p_lease_owner: LEASE_OWNER,
          p_last_error: "event_owner_missing_for_quota",
          p_give_up: true,
          p_backoff_seconds: 0,
        });
        failed++;
        continue;
      }

      const { data: reserved, error: reserveErr } = await supabase.rpc("reserve_email_quota", {
        p_user_id: eventRow.user_id,
        p_count: 1,
      });
      if (reserveErr || reserved === false) {
        await supabase.rpc("fail_email_job", {
          p_job_id: job.id,
          p_lease_owner: LEASE_OWNER,
          p_last_error: reserveErr?.message || "reserve_email_quota_denied",
          p_give_up: /limit|upgrade|subscription/i.test(reserveErr?.message || ""),
          p_backoff_seconds: 3600,
        });
        failed++;
        continue;
      }

      const result = await sendBrevo({
        toEmail: job.recipient_email,
        toName: job.recipient_name,
        subject,
        html,
      });

      if (result.ok && result.messageId) {
        accepted++;
        await supabase.rpc("complete_email_job", {
          p_job_id: job.id,
          p_lease_owner: LEASE_OWNER,
          p_provider: "brevo",
          p_provider_message_id: result.messageId,
        });

        try {
          await supabase.from("email_logs").insert({
            event_id: job.event_id,
            recipient_email: job.recipient_email,
            recipient_name: job.recipient_name,
            subject,
            status: "accepted",
            error: `provider=brevo; messageId=${result.messageId}; job=${job.id}`,
          });
        } catch {
          /* best-effort */
        }
        continue;
      }

      // Ambiguous provider response: do NOT blindly resend / reclaim.
      if (result.ambiguous || (result.ok && !result.messageId)) {
        uncertain++;
        await supabase.rpc("mark_email_job_uncertain", {
          p_job_id: job.id,
          p_lease_owner: LEASE_OWNER,
          p_last_error: result.errorText || "ambiguous_provider_response_no_message_id",
          p_provider: "brevo",
        });
        continue;
      }

      failed++;
      const attempts = job.attempt_count ?? 1;
      const giveUp = attempts >= MAX_ATTEMPTS || result.status === 400;
      const backoffMins = Math.min(60, 2 ** Math.min(attempts, 5));
      await supabase.rpc("fail_email_job", {
        p_job_id: job.id,
        p_lease_owner: LEASE_OWNER,
        p_last_error: result.errorText,
        p_give_up: giveUp,
        p_backoff_seconds: giveUp ? 0 : backoffMins * 60,
      });
    }

    return new Response(
      JSON.stringify({
        success: true,
        dryRun,
        processed: jobs.length,
        accepted,
        failed,
        uncertain,
        skipped,
        deliveryConfirmed: false,
        note: "accepted requires provider messageId; uncertain is never auto-reclaimed for resend; lease-owner verified on complete/fail.",
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ success: false, error: (err as Error).message || "Server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});

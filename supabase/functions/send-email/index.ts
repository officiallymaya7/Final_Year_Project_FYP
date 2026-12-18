import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const BREVO_API_KEY = Deno.env.get("BREVO_API_KEY");
const BREVO_FROM_EMAIL = Deno.env.get("BREVO_FROM_EMAIL");
const BREVO_FROM_NAME = Deno.env.get("BREVO_FROM_NAME") ?? "Creovator";

/** Legacy Resend fallback — preferred path is Brevo. */
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const RESEND_FROM = Deno.env.get("RESEND_FROM") ?? "Creovator <onboarding@resend.dev>";

/** Soft daily guard aligned with Brevo free plan (300/day account-wide). */
const BREVO_DAILY_SOFT_LIMIT = Number(Deno.env.get("BREVO_DAILY_SOFT_LIMIT") ?? "300");

interface Recipient {
  email: string;
  name?: string;
  vars?: Record<string, string>;
}

interface EmailAttachment {
  name: string;
  contentBase64: string;
  contentType?: string;
}

type Provider = "brevo" | "resend";

function resolveProvider(): { provider: Provider } | { error: string } {
  if (BREVO_API_KEY) {
    if (!BREVO_FROM_EMAIL) {
      return {
        error:
          "BREVO_API_KEY is set but BREVO_FROM_EMAIL is missing. Configure a verified Brevo sender.",
      };
    }
    return { provider: "brevo" };
  }
  if (RESEND_API_KEY) {
    return { provider: "resend" };
  }
  return {
    error:
      "Email service is not configured. Set BREVO_API_KEY + BREVO_FROM_EMAIL (preferred) or RESEND_API_KEY.",
  };
}

function personalize(template: string, vars: Record<string, string>) {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) => vars[key] ?? "");
}

function toHtml(text: string) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#111827;white-space:pre-wrap;">${
    text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  }</div>`;
}

async function sendViaBrevo(
  r: Recipient,
  subject: string,
  html: string,
  attachments: EmailAttachment[]
) {
  const payload: Record<string, unknown> = {
    sender: { email: BREVO_FROM_EMAIL, name: BREVO_FROM_NAME },
    to: [{ email: r.email, name: r.name || undefined }],
    subject,
    htmlContent: html,
  };
  if (attachments.length > 0) {
    payload.attachment = attachments.map((a) => ({
      name: a.name,
      content: a.contentBase64,
    }));
  }

  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "api-key": BREVO_API_KEY!,
    },
    body: JSON.stringify(payload),
  });

  const bodyText = await res.text();
  let messageId: string | null = null;
  try {
    messageId = JSON.parse(bodyText)?.messageId ?? null;
  } catch {
    /* non-JSON */
  }

  return {
    ok: res.ok,
    statusCode: res.status,
    messageId,
    errorText: res.ok ? null : bodyText.slice(0, 500),
  };
}

async function sendViaResend(
  r: Recipient,
  subject: string,
  html: string,
  attachments: EmailAttachment[]
) {
  const payload: Record<string, unknown> = {
    from: RESEND_FROM,
    to: [r.email],
    subject,
    html,
  };
  if (attachments.length > 0) {
    payload.attachments = attachments.map((a) => ({
      filename: a.name,
      content: a.contentBase64,
      contentType: a.contentType || "application/octet-stream",
    }));
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const bodyText = await res.text();
  let messageId: string | null = null;
  try {
    messageId = JSON.parse(bodyText)?.id ?? null;
  } catch {
    /* non-JSON */
  }

  return {
    ok: res.ok,
    statusCode: res.status,
    messageId,
    errorText: res.ok ? null : bodyText.slice(0, 500),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(
        JSON.stringify({ success: false, error: "Unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );

    const jwt = authHeader.slice("Bearer ".length).trim();
    const { data: userData, error: userErr } = await supabase.auth.getUser(jwt);
    if (userErr || !userData.user) {
      return new Response(
        JSON.stringify({ success: false, error: "Unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const user = userData.user;
    const isAdmin =
      (user.app_metadata?.role === "super_admin" || user.app_metadata?.role === "admin") &&
      user.app_metadata?.is_demo !== true;

    if (!isAdmin) {
      const { data: allowed, error: entErr } = await supabase.rpc("user_has_entitlement", {
        p_flag: "email_automation",
        p_user_id: user.id,
      });
      if (entErr) {
        const { data: planRows } = await supabase.rpc("get_user_plan_entitlements", {
          p_user_id: user.id,
        });
        const row = Array.isArray(planRows) ? planRows[0] : planRows;
        const flags = (row?.entitlements ?? {}) as Record<string, boolean>;
        const isActiveDemo = row?.is_demo === true;
        if (!isActiveDemo && flags.email_automation !== true) {
          return new Response(
            JSON.stringify({ success: false, error: "Upgrade required for email automation." }),
            { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      } else if (allowed !== true) {
        return new Response(
          JSON.stringify({ success: false, error: "Upgrade required for email automation." }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    const body = await req.json() as {
      recipients: Recipient[];
      subject: string;
      content: string;
      eventId?: string;
      attachments?: EmailAttachment[];
      dryRun?: boolean;
    };

    const { recipients, subject, content, eventId } = body;
    const attachments = Array.isArray(body.attachments) ? body.attachments : [];
    const dryRun = body.dryRun === true;

    if (!Array.isArray(recipients) || recipients.length === 0 || !subject || !content) {
      return new Response(
        JSON.stringify({ success: false, error: "recipients, subject and content are required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Guard oversized attachment payloads (Brevo practical limit ~ few MB).
    const attachmentBytes = attachments.reduce(
      (sum, a) => sum + Math.floor((a.contentBase64?.length || 0) * 0.75),
      0
    );
    if (attachmentBytes > 8_000_000) {
      return new Response(
        JSON.stringify({ success: false, error: "Attachments exceed 8MB total limit." }),
        { status: 413, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (eventId && !isAdmin) {
      const { data: eventRow } = await supabase
        .from("events")
        .select("id, user_id")
        .eq("id", eventId)
        .maybeSingle();
      if (!eventRow || String(eventRow.user_id) !== String(user.id)) {
        return new Response(
          JSON.stringify({ success: false, error: "Forbidden: event not owned by caller" }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    const providerResolved = resolveProvider();
    if ("error" in providerResolved) {
      return new Response(
        JSON.stringify({ success: false, error: providerResolved.error }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    const { provider } = providerResolved;

    const recipientCount = recipients.filter((r) => r?.email).length;
    if (recipientCount > 0 && !isAdmin && !dryRun) {
      // Signature: reserve_email_quota(p_user_id uuid, p_count int default 1) returns boolean.
      // Raises on limit / missing subscription; true when reserved (or unlimited/demo/legacy).
      const { data: reserved, error: reserveErr } = await supabase.rpc("reserve_email_quota", {
        p_user_id: user.id,
        p_count: recipientCount,
      });
      if (reserveErr || reserved === false) {
        const msg = reserveErr?.message || "Email quota exceeded";
        const status = /limit|upgrade|subscription/i.test(msg) ? 403 : 500;
        return new Response(
          JSON.stringify({ success: false, error: msg }),
          { status, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    if (provider === "brevo" && recipientCount > 0 && !dryRun) {
      const dayStart = new Date();
      dayStart.setUTCHours(0, 0, 0, 0);
      const { count } = await supabase
        .from("email_logs")
        .select("id", { count: "exact", head: true })
        .in("status", ["accepted", "sent"])
        .gte("created_at", dayStart.toISOString());

      if ((count ?? 0) + recipientCount > BREVO_DAILY_SOFT_LIMIT) {
        return new Response(
          JSON.stringify({
            success: false,
            error: `Daily email limit reached (${BREVO_DAILY_SOFT_LIMIT}/day on the Brevo free plan). Try again tomorrow or reduce recipients.`,
          }),
          { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    let accepted = 0;
    let failed = 0;
    const logs: Record<string, unknown>[] = [];
    const results: { email: string; status: string; messageId?: string | null; error?: string | null }[] = [];

    for (const r of recipients) {
      if (!r?.email) {
        failed++;
        continue;
      }

      const vars = {
        name: r.name || "Participant",
        email: r.email,
        ...(r.vars || {}),
      };
      const personalizedSubject = personalize(subject, vars);
      const personalizedContent = personalize(content, vars);
      const html = toHtml(personalizedContent);

      if (dryRun) {
        accepted++;
        results.push({ email: r.email, status: "dry_run", messageId: null });
        logs.push({
          event_id: eventId ?? null,
          recipient_email: r.email,
          recipient_name: r.name ?? null,
          subject: personalizedSubject,
          status: "dry_run",
          error: "dry_run_no_provider_call",
        });
        continue;
      }

      let status = "accepted";
      let errorMsg: string | null = null;
      let providerMessageId: string | null = null;

      try {
        const result =
          provider === "brevo"
            ? await sendViaBrevo(r, personalizedSubject, html, attachments)
            : await sendViaResend(r, personalizedSubject, html, attachments);

        providerMessageId = result.messageId;
        if (!result.ok) {
          status = "failed";
          errorMsg = result.errorText;
          failed++;
        } else {
          accepted++;
        }
      } catch (e) {
        status = "failed";
        errorMsg = (e as Error).message;
        failed++;
      }

      results.push({
        email: r.email,
        status,
        messageId: providerMessageId,
        error: errorMsg,
      });

      logs.push({
        event_id: eventId ?? null,
        recipient_email: r.email,
        recipient_name: r.name ?? null,
        subject: personalizedSubject,
        status,
        error: errorMsg
          ? `${errorMsg}${providerMessageId ? ` [id:${providerMessageId}]` : ""}`
          : providerMessageId
            ? `provider=${provider}; messageId=${providerMessageId}`
            : `provider=${provider}`,
      });
    }

    try {
      if (logs.length > 0) await supabase.from("email_logs").insert(logs);
    } catch (_) {
      /* best-effort */
    }

    return new Response(
      JSON.stringify({
        success: true,
        provider,
        dryRun,
        sent: accepted,
        accepted,
        failed,
        results,
        deliveryConfirmed: false,
        note:
          dryRun
            ? "Dry run only — no provider calls were made."
            : "Counts reflect provider acceptance only. Inbox delivery is not confirmed without webhooks.",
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

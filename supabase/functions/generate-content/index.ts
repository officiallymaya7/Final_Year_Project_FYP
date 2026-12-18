import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
/**
 * Verified against Google AI Studio models docs (Dec 2026):
 *   gemini-3.5-flash-lite — stable; official replacement routing target for gemini-2.5-flash
 *   gemini-3.6-flash — stable
 *   gemini-3.8-flash — stable (newer Flash)
 *   gemini-4-hydrogen — stable (newer family; may help if 3.x unavailable on account)
 * Override with GEMINI_MODEL secret when needed.
 */
const GEMINI_MODEL_PRIMARY =
  Deno.env.get("GEMINI_MODEL")?.trim() || "gemini-3.5-flash-lite";
const GEMINI_MODEL_FALLBACKS = [
  "gemini-3.6-flash",
  "gemini-3.8-flash",
  "gemini-3.1-flash-lite",
  "gemini-4-hydrogen",
];

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type ChatTurn = { role: "user" | "ai" | "model" | "assistant"; content: string };

function isEmailContentType(contentType: string): boolean {
  return /email|invitation|congratulat|thank you|certificate delivery|announcement/i.test(
    contentType
  );
}

function resolveLifecycleFromDates(
  startDate: string | null | undefined,
  endDate: string | null | undefined,
  nowMs = Date.now()
): "upcoming" | "ongoing" | "completed" | "unknown" {
  const start = startDate ? Date.parse(startDate) : NaN;
  const end = endDate ? Date.parse(endDate) : NaN;
  if (!Number.isFinite(start) && !Number.isFinite(end)) return "unknown";
  const s = Number.isFinite(start) ? start : end;
  const e = Number.isFinite(end) ? end : start;
  if (Number.isFinite(e) && nowMs > e) return "completed";
  if (Number.isFinite(s) && nowMs < s) return "upcoming";
  if (
    (Number.isFinite(s) && Number.isFinite(e) && nowMs >= s && nowMs <= e) ||
    (Number.isFinite(s) && !Number.isFinite(end) && nowMs >= s)
  ) {
    return "ongoing";
  }
  return "unknown";
}

function stripSubjectPrefix(raw: string): string {
  return String(raw || "")
    .replace(/^\s*subject\s*:\s*/i, "")
    .replace(/^#+\s*/, "")
    .trim();
}

function stripMarkdownLight(raw: string): string {
  let text = String(raw || "").replace(/\r\n/g, "\n");
  text = text.replace(/```[\w]*\n?/g, "").replace(/```/g, "");
  text = text.replace(/^#{1,6}\s+/gm, "");
  text = text.replace(/\*\*\*(.+?)\*\*\*/g, "$1");
  text = text.replace(/\*\*(.+?)\*\*/g, "$1");
  text = text.replace(/\*([^*\n]+)\*/g, "$1");
  text = text.replace(/__(.+?)__/g, "$1");
  text = text.replace(/_([^_\n]+)_/g, "$1");
  text = text.replace(/`([^`]+)`/g, "$1");
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)");
  text = text.replace(/^\s*[-*+]\s+/gm, "• ");
  text = text.replace(/\n{3,}/g, "\n\n");
  return text.trim();
}

function parseEmailDraft(raw: string): { subject: string; body: string; content: string } {
  const cleaned = stripMarkdownLight(raw);
  const lines = cleaned.split("\n");
  const subjectIdx = lines.findIndex((l) => /^\s*subject\s*:/i.test(l));
  let subject = "";
  let body = cleaned;
  if (subjectIdx >= 0) {
    subject = stripSubjectPrefix(lines[subjectIdx]).slice(0, 120);
    body = lines
      .filter((_, i) => i !== subjectIdx)
      .join("\n")
      .replace(/^\n+/, "")
      .trim();
  } else {
    const firstIdx = lines.findIndex((l) => l.trim());
    if (firstIdx >= 0) {
      subject = stripSubjectPrefix(lines[firstIdx]).slice(0, 120);
      body = lines
        .slice(firstIdx + 1)
        .join("\n")
        .replace(/^\n+/, "")
        .trim();
    }
  }
  const content = subject ? `Subject: ${subject}\n\n${body}` : body;
  return { subject, body, content };
}

function buildGeminiContents(history: ChatTurn[], prompt: string) {
  const contents: { role: "user" | "model"; parts: { text: string }[] }[] = [];

  for (const turn of history) {
    const text = String(turn.content || "").trim();
    if (!text) continue;
    const role =
      turn.role === "ai" || turn.role === "model" || turn.role === "assistant"
        ? "model"
        : "user";
    contents.push({ role, parts: [{ text }] });
  }

  contents.push({ role: "user", parts: [{ text: prompt }] });
  return contents;
}

async function callGemini(
  model: string,
  systemInstruction: string,
  contents: { role: "user" | "model"; parts: { text: string }[] }[]
) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${GEMINI_API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 4096,
        },
      }),
    }
  );

  const errorText = response.ok ? "" : await response.text();
  return { response, errorText };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""
    );
    const jwt = authHeader.slice("Bearer ".length).trim();
    const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(jwt);
    if (userErr || !userData.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const user = userData.user;
    const isAdmin =
      (user.app_metadata?.role === "super_admin" || user.app_metadata?.role === "admin") &&
      user.app_metadata?.is_demo !== true;

    // Never trust stale JWT is_demo alone — user_has_entitlement checks active demo sub
    if (!isAdmin) {
      const { data: allowed, error: entErr } = await supabaseAdmin.rpc("user_has_entitlement", {
        p_flag: "ai_content",
        p_user_id: user.id,
      });
      if (entErr) {
        const { data: planRows } = await supabaseAdmin.rpc("get_user_plan_entitlements", {
          p_user_id: user.id,
        });
        const row = Array.isArray(planRows) ? planRows[0] : planRows;
        const flags = (row?.entitlements ?? {}) as Record<string, boolean>;
        const isActiveDemo = row?.is_demo === true;
        if (!isActiveDemo && flags.ai_content !== true) {
          return new Response(
            JSON.stringify({ error: "Upgrade required for AI content generation." }),
            {
              status: 403,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            }
          );
        }
      } else if (allowed !== true) {
        return new Response(
          JSON.stringify({ error: "Upgrade required for AI content generation." }),
          {
            status: 403,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          }
        );
      }
    }

    const body = await req.json();
    const prompt = String(body?.prompt || "").trim();
    const contentType = String(body?.contentType || "").trim();
    const history = Array.isArray(body?.history) ? (body.history as ChatTurn[]) : [];
    const eventContext = body?.eventContext as
      | {
          id?: string;
          name?: string;
          type?: string;
          venue?: string;
          startDate?: string;
          endDate?: string;
          description?: string;
          lifecycle?: string;
          lifecycleNote?: string;
        }
      | null
      | undefined;
    const emailMode = isEmailContentType(contentType);

    if (!prompt || !contentType) {
      return new Response(
        JSON.stringify({ error: "Missing prompt or contentType" }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    if (!GEMINI_API_KEY) {
      return new Response(
        JSON.stringify({ error: "AI service is not configured." }),
        {
          status: 503,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    let ownedEventBlock = "";
    let missingFacts: string[] = [];
    if (eventContext?.id && !isAdmin) {
      const { data: eventRow } = await supabaseAdmin
        .from("events")
        .select("id, name, type, venue, start_date, end_date, description, user_id")
        .eq("id", eventContext.id)
        .maybeSingle();
      if (eventRow && String(eventRow.user_id) === String(user.id)) {
        const { data: brand } = await supabaseAdmin
          .from("event_brand_kit")
          .select("primary_color, secondary_color, accent_color, logo_url")
          .eq("event_id", eventRow.id)
          .maybeSingle();
        const { data: catRows } = await supabaseAdmin
          .from("participants")
          .select("category")
          .eq("event_id", eventRow.id)
          .not("category", "is", null)
          .limit(200);
        const categories = [
          ...new Set(
            (catRows || [])
              .map((r: { category?: string | null }) => (r.category || "").trim())
              .filter(Boolean)
          ),
        ].slice(0, 30);

        const fact = (label: string, value: unknown) => {
          const v = value == null ? "" : String(value).trim();
          if (!v) {
            missingFacts.push(label);
            return `- ${label}: (not on record)`;
          }
          return `- ${label}: ${v}`;
        };

        const lifecycle =
          eventContext?.lifecycle ||
          resolveLifecycleFromDates(eventRow.start_date, eventRow.end_date);
        const lifecycleNote =
          eventContext?.lifecycleNote ||
          (lifecycle === "upcoming"
            ? "The event has not started yet. Use future tense."
            : lifecycle === "ongoing"
              ? "The event is currently in progress. Use present tense."
              : lifecycle === "completed"
                ? "The event has already ended. Use past tense. Do not describe it as upcoming."
                : "Event timing relative to now is unclear. Avoid inventing whether it is upcoming or completed.");

        ownedEventBlock = `
Verified event records (authoritative — do not contradict):
${fact("Name", eventRow.name)}
${fact("Type", eventRow.type)}
${fact("Venue", eventRow.venue)}
${fact("Start", eventRow.start_date)}
${fact("End", eventRow.end_date)}
${fact("Description", eventRow.description)}
- Lifecycle status (authoritative): ${lifecycle}
- Lifecycle guidance: ${lifecycleNote}
- Participant categories on record: ${categories.length ? categories.join(", ") : "(none listed)"}
- Branding primary: ${brand?.primary_color ?? "(not set)"}
- Branding secondary: ${brand?.secondary_color ?? "(not set)"}
- Branding accent: ${brand?.accent_color ?? "(not set)"}
- Logo URL on record: ${brand?.logo_url ? "yes" : "no"}
Missing on record: ${missingFacts.length ? missingFacts.join(", ") : "none"}`;
      }
    } else if (eventContext?.name) {
      const lifecycle =
        eventContext.lifecycle ||
        resolveLifecycleFromDates(eventContext.startDate, eventContext.endDate);
      ownedEventBlock = `
Organizer-selected event label (limited context):
- Name: ${eventContext.name}
- Type: ${eventContext.type ?? "(not provided)"}
- Venue: ${eventContext.venue ?? "(not provided)"}
- Lifecycle status: ${lifecycle}
- Lifecycle guidance: ${eventContext.lifecycleNote ?? "Respect event timing; do not invent dates."}`;
    }

    const emailOutputRules = emailMode
      ? `Email output rules (strict):
- Produce a professional plain-text email suitable for an organizer email editor.
- Do NOT use Markdown (no **, ##, bullets with -, or raw formatting symbols).
- Put the subject on the first line as: Subject: <concise subject without repeating the word Subject>
- Leave a blank line, then the email body with clear paragraph spacing.
- Respect event lifecycle tense (upcoming / ongoing / completed).
- You may use {{name}} or {{email}} merge fields when personalization helps.
- Never invent event details.`
      : `Output rules:
- Do not include placeholder brackets like [Name] unless the user asks for merge fields such as {{name}}.
- Prefer Markdown when helpful for non-email content types.
- Never claim that an email was sent. You only draft content.`;

    const systemInstruction = `You are a professional event content writer for Creovator.
Generate a ${contentType} that is professional, concise, and ready to use.

Factual rules (strict):
- Use ONLY verified event records below and explicit user statements for facts.
- Do NOT invent speakers, sponsors, dates, venues, organizations, participant counts, or other event facts.
- Venue is not an organization. Do not treat venue as organization.
- If a needed fact is missing from records and the user did not supply it, ask a short clarifying question OR clearly mark it as missing — never fabricate it.
- Creative wording and structure are allowed; factual details must be grounded.
- Respect the event lifecycle status when referring to timing.

${emailOutputRules}
- Answer the user's exact latest request using the conversation history for continuity.

${ownedEventBlock}`;

    const contents = buildGeminiContents(history.slice(-20), prompt);
    const modelsToTry = [
      GEMINI_MODEL_PRIMARY,
      ...GEMINI_MODEL_FALLBACKS.filter((m) => m !== GEMINI_MODEL_PRIMARY),
    ];

    let generatedText = "";
    let usedModel = modelsToTry[0];
    let lastError = "";

    for (const model of modelsToTry) {
      const { response, errorText } = await callGemini(model, systemInstruction, contents);
      if (response.ok) {
        const data = await response.json();
        const candidate = data?.candidates?.[0];
        const blockReason =
          data?.promptFeedback?.blockReason ||
          candidate?.finishReason === "SAFETY" ||
          candidate?.finishReason === "BLOCKLIST"
            ? String(data?.promptFeedback?.blockReason || candidate?.finishReason)
            : "";
        const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
        // Use only real model text parts from this API response — never fabricate content.
        const text = parts
          .map((p: { text?: string }) => (typeof p?.text === "string" ? p.text : ""))
          .join("")
          .trim();

        if (blockReason) {
          lastError = `blocked:${blockReason}`;
          break;
        }
        if (!text) {
          lastError = "empty_candidate";
          // Try next model only if this response had no usable text.
          continue;
        }

        generatedText = text;
        usedModel = model;
        lastError = "";
        break;
      }

      lastError = errorText;
      console.error(`Gemini API error (${model}):`, errorText);
      // Retry on model-not-found / deprecated; stop on auth/quota style failures.
      const lower = errorText.toLowerCase();
      if (
        response.status === 401 ||
        response.status === 403 ||
        lower.includes("api key") ||
        lower.includes("permission") ||
        lower.includes("quota")
      ) {
        break;
      }
    }

    if (!generatedText.trim()) {
      return new Response(
        JSON.stringify({
          error: "AI generation failed. Please try again.",
          detail: lastError ? "Provider returned no usable content for this query." : undefined,
        }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    if (emailMode) {
      const parsed = parseEmailDraft(generatedText);
      return new Response(
        JSON.stringify({
          content: parsed.content,
          subject: parsed.subject,
          body: parsed.body,
          model: usedModel,
        }),
        {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    return new Response(
      JSON.stringify({ content: generatedText, model: usedModel }),
      {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  } catch (error) {
    console.error("Function error:", error);
    return new Response(
      JSON.stringify({ error: (error as Error).message || "Something went wrong" }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});

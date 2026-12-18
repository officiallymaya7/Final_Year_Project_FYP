/**
 * Pure helpers for Email Automation UX (preview / test / bulk confirm).
 */

export type EmailRecipient = { email: string; name: string; id?: string };

export function buildBulkConfirmCopy(opts: {
  eventName: string;
  recipientCount: number;
  subject: string;
}): { title: string; body: string } {
  const eventLabel = opts.eventName.trim() || "this event";
  const subject = opts.subject.trim() || "(no subject)";
  return {
    title: "Confirm send",
    body: `Send this email to ${opts.recipientCount} recipient${
      opts.recipientCount === 1 ? "" : "s"
    } for ${eventLabel}?\n\nSubject: ${subject}\n\nEmails are accepted by the email service for delivery — this is not an inbox delivery confirmation.`,
  };
}

export function insertPersonalizationToken(
  content: string,
  token: "{{name}}" | "{{email}}",
  selectionStart?: number,
  selectionEnd?: number
): { content: string; caret: number } {
  const start = selectionStart ?? content.length;
  const end = selectionEnd ?? content.length;
  const next = content.slice(0, start) + token + content.slice(end);
  return { content: next, caret: start + token.length };
}

export function formatSendOutcome(data: {
  dryRun?: boolean;
  accepted?: number;
  sent?: number;
  failed?: number;
  skipped?: number;
  pending?: number;
}): { tone: "preview" | "success" | "partial" | "failure"; message: string } {
  const accepted = data.accepted ?? data.sent ?? 0;
  const failed = data.failed ?? 0;
  const skipped = data.skipped ?? 0;
  const pending = data.pending ?? 0;

  if (data.dryRun) {
    return {
      tone: "preview",
      message: `Preview ready for ${accepted} recipient${accepted === 1 ? "" : "s"}. No emails were sent.`,
    };
  }
  if (failed > 0 && accepted === 0) {
    return {
      tone: "failure",
      message: `Unable to send. ${failed} failed${skipped ? `, ${skipped} skipped` : ""}.`,
    };
  }
  if (failed > 0) {
    return {
      tone: "partial",
      message: `Partially completed: ${accepted} accepted by the email service, ${failed} failed${
        skipped ? `, ${skipped} skipped` : ""
      }. Acceptance is not inbox delivery confirmation.`,
    };
  }
  const extras = [
    pending ? `${pending} pending` : "",
    skipped ? `${skipped} skipped` : "",
  ]
    .filter(Boolean)
    .join(", ");
  return {
    tone: "success",
    message: `Accepted by the email service for ${accepted} recipient${accepted === 1 ? "" : "s"}${
      extras ? ` (${extras})` : ""
    }. This is not an inbox delivery confirmation.`,
  };
}

export function resolveTestRecipient(
  recipients: EmailRecipient[],
  testEmail: string
): EmailRecipient | null {
  const want = testEmail.trim().toLowerCase();
  if (!want) return recipients[0] || null;
  return recipients.find((r) => r.email.toLowerCase() === want) || null;
}

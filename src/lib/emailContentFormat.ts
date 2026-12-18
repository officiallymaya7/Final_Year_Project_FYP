/**
 * Helpers for AI → email transfer and organizer-facing email formatting.
 * Pure functions — safe for unit tests without network.
 */

export type EventLifecycle = "upcoming" | "ongoing" | "completed" | "unknown";

export function stripSubjectPrefix(raw: string): string {
  return (raw || "")
    .replace(/^\s*subject\s*:\s*/i, "")
    .replace(/^#+\s*/, "")
    .trim();
}

/** Light Markdown → plain email text (keeps paragraphs). */
export function stripMarkdownForEmail(raw: string): string {
  let text = (raw || "").replace(/\r\n/g, "\n");
  // Remove fenced code blocks markers but keep inner text
  text = text.replace(/```[\w]*\n?/g, "").replace(/```/g, "");
  // Headings
  text = text.replace(/^#{1,6}\s+/gm, "");
  // Bold / italic
  text = text.replace(/\*\*\*(.+?)\*\*\*/g, "$1");
  text = text.replace(/\*\*(.+?)\*\*/g, "$1");
  text = text.replace(/\*([^*\n]+)\*/g, "$1");
  text = text.replace(/__(.+?)__/g, "$1");
  text = text.replace(/_([^_\n]+)_/g, "$1");
  // Inline code
  text = text.replace(/`([^`]+)`/g, "$1");
  // Links [label](url)
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)");
  // List markers
  text = text.replace(/^\s*[-*+]\s+/gm, "• ");
  text = text.replace(/^\s*\d+\.\s+/gm, (m) => m.replace(/^(\s*)(\d+)\.\s+/, "$1$2. "));
  // Collapse 3+ blank lines
  text = text.replace(/\n{3,}/g, "\n\n");
  return text.trim();
}

/**
 * Split AI draft into subject + body.
 * Prefers explicit Subject: line; otherwise first non-empty line as subject.
 */
export function splitEmailSubjectAndBody(raw: string): { subject: string; body: string } {
  const cleaned = stripMarkdownForEmail(raw);
  const lines = cleaned.split("\n");
  const subjectLineIdx = lines.findIndex((l) => /^\s*subject\s*:/i.test(l));
  if (subjectLineIdx >= 0) {
    const subject = stripSubjectPrefix(lines[subjectLineIdx]);
    const body = lines
      .filter((_, i) => i !== subjectLineIdx)
      .join("\n")
      .replace(/^\n+/, "")
      .trim();
    return { subject: subject.slice(0, 120), body };
  }
  const firstIdx = lines.findIndex((l) => l.trim());
  if (firstIdx < 0) return { subject: "", body: "" };
  const subject = stripSubjectPrefix(lines[firstIdx]).slice(0, 120);
  const body = lines
    .slice(firstIdx + 1)
    .join("\n")
    .replace(/^\n+/, "")
    .trim();
  return { subject, body: body || cleaned };
}

export function resolveEventLifecycle(
  startDate: string | null | undefined,
  endDate: string | null | undefined,
  now: Date = new Date()
): EventLifecycle {
  const start = startDate ? Date.parse(startDate) : NaN;
  const end = endDate ? Date.parse(endDate) : NaN;
  const t = now.getTime();
  if (!Number.isFinite(start) && !Number.isFinite(end)) return "unknown";
  const s = Number.isFinite(start) ? start : end;
  const e = Number.isFinite(end) ? end : start;
  if (Number.isFinite(e) && t > e) return "completed";
  if (Number.isFinite(s) && t < s) return "upcoming";
  if (
    (Number.isFinite(s) && Number.isFinite(e) && t >= s && t <= e) ||
    (Number.isFinite(s) && !Number.isFinite(end) && t >= s)
  ) {
    return "ongoing";
  }
  return "unknown";
}

export function lifecycleInstruction(lifecycle: EventLifecycle): string {
  switch (lifecycle) {
    case "upcoming":
      return "The event has not started yet. Use future tense (upcoming / will take place).";
    case "ongoing":
      return "The event is currently in progress. Use present tense (is underway / happening now).";
    case "completed":
      return "The event has already ended. Use past tense (took place / thank you for attending). Do not describe it as upcoming.";
    default:
      return "Event timing relative to now is unclear from records. Avoid inventing whether it is upcoming or completed.";
  }
}

/** Build attachment map ensuring each recipient gets only their own file. */
export function mapIdCardAttachments(
  results: { participantId: string; participantName: string; email?: string | null; fileUrl: string }[]
): { participantId: string; email: string; fileUrl: string; filename: string }[] {
  return results
    .filter((r) => r.email && r.fileUrl)
    .map((r) => ({
      participantId: r.participantId,
      email: String(r.email),
      fileUrl: r.fileUrl,
      filename: `${r.participantName.replace(/\s+/g, "_")}_id_card.png`,
    }));
}

import { describe, expect, it } from "vitest";
import {
  buildBulkConfirmCopy,
  formatSendOutcome,
  insertPersonalizationToken,
  resolveTestRecipient,
} from "./emailAutomationGuards";
import {
  lifecycleInstruction,
  resolveEventLifecycle,
  splitEmailSubjectAndBody,
  stripMarkdownForEmail,
  stripSubjectPrefix,
} from "./emailContentFormat";

describe("emailAutomationGuards", () => {
  it("builds bulk confirmation with event, count, and subject", () => {
    const copy = buildBulkConfirmCopy({
      eventName: "Tech Summit",
      recipientCount: 3,
      subject: "Welcome",
    });
    expect(copy.body).toContain("3 recipients");
    expect(copy.body).toContain("Tech Summit");
    expect(copy.body).toContain("Welcome");
    expect(copy.body).not.toMatch(/Brevo|dry-run/i);
  });

  it("formats preview vs live outcomes without claiming inbox delivery", () => {
    const preview = formatSendOutcome({ dryRun: true, accepted: 5 });
    expect(preview.tone).toBe("preview");
    expect(preview.message).toMatch(/No emails were sent/i);

    const ok = formatSendOutcome({ accepted: 2, failed: 0 });
    expect(ok.tone).toBe("success");
    expect(ok.message).toMatch(/not an inbox delivery confirmation/i);

    const partial = formatSendOutcome({ accepted: 1, failed: 2 });
    expect(partial.tone).toBe("partial");
  });

  it("inserts personalization tokens at caret", () => {
    const next = insertPersonalizationToken("Hello ", "{{name}}", 6, 6);
    expect(next.content).toBe("Hello {{name}}");
    expect(next.caret).toBe("Hello {{name}}".length);
  });

  it("resolves explicit test recipient", () => {
    const pool = [
      { email: "a@x.com", name: "A" },
      { email: "b@x.com", name: "B" },
    ];
    expect(resolveTestRecipient(pool, "b@x.com")?.name).toBe("B");
    expect(resolveTestRecipient(pool, "")?.email).toBe("a@x.com");
  });
});

describe("emailContentFormat", () => {
  it("strips Subject: prefixes", () => {
    expect(stripSubjectPrefix("Subject: Hello there")).toBe("Hello there");
  });

  it("strips markdown for email body", () => {
    const out = stripMarkdownForEmail("**Type:** Workshop\n\n## Venue\nHall A");
    expect(out).not.toContain("**");
    expect(out).not.toContain("##");
    expect(out).toContain("Type: Workshop");
    expect(out).toContain("Venue");
  });

  it("splits subject and body from AI draft", () => {
    const split = splitEmailSubjectAndBody(
      "Subject: Join us tomorrow\n\nDear {{name}},\n\nSee you soon."
    );
    expect(split.subject).toBe("Join us tomorrow");
    expect(split.body).toContain("Dear {{name}}");
    expect(split.body).not.toMatch(/^Subject:/i);
  });

  it("resolves event lifecycle from dates", () => {
    const now = new Date("2026-06-15T12:00:00Z");
    expect(
      resolveEventLifecycle("2026-07-01T00:00:00Z", "2026-07-02T00:00:00Z", now)
    ).toBe("upcoming");
    expect(
      resolveEventLifecycle("2026-06-01T00:00:00Z", "2026-06-20T00:00:00Z", now)
    ).toBe("ongoing");
    expect(
      resolveEventLifecycle("2026-01-01T00:00:00Z", "2026-01-02T00:00:00Z", now)
    ).toBe("completed");
    expect(lifecycleInstruction("completed")).toMatch(/past tense/i);
    expect(lifecycleInstruction("upcoming")).toMatch(/future tense/i);
  });
});

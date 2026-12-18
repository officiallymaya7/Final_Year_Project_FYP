import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  canActivateEmailCampaign,
  canEditCampaignContent,
  claimEmailJobs,
  extractSecureQrToken,
  isCertificateEligible,
  parkExpiredProcessingLeases,
  recordAttendanceAtomic,
  shouldBlindResend,
  validateQrCredentialForScan,
  verifyLeaseOwner,
} from "./organizerOpsGuards";

const root = resolve(__dirname, "../..");
const sql007 = readFileSync(
  resolve(root, "supabase/proposed_migrations/007_organizer_qr_credentials_and_email_queue.sql"),
  "utf8"
);
const sql008 = readFileSync(
  resolve(root, "supabase/proposed_migrations/008_attendance_write_cutover.sql"),
  "utf8"
);
const sqlPreflight = readFileSync(
  resolve(root, "supabase/proposed_migrations/007_preflight_readonly.sql"),
  "utf8"
);
const designerHelpers = readFileSync(resolve(root, "src/lib/designerHelpers.ts"), "utf8");
const generateContent = readFileSync(
  resolve(root, "supabase/functions/generate-content/index.ts"),
  "utf8"
);
const processEmailJobs = readFileSync(
  resolve(root, "supabase/functions/process-email-jobs/index.ts"),
  "utf8"
);
const sendEmail = readFileSync(resolve(root, "supabase/functions/send-email/index.ts"), "utf8");

describe("organizerOpsGuards — QR ownership / revocation", () => {
  it("rejects legacy participant/event QR payloads", () => {
    expect(extractSecureQrToken(JSON.stringify({ participantId: "p1", eventId: "e1" }))).toEqual({
      ok: false,
      reason: "legacy_payload_rejected",
    });
    expect(extractSecureQrToken("creavator:p1:e1")).toEqual({
      ok: false,
      reason: "legacy_colon_payload_rejected",
    });
  });

  it("accepts opaque token payloads", () => {
    const token = "a".repeat(64);
    expect(extractSecureQrToken(JSON.stringify({ token }))).toEqual({ ok: true, token });
    expect(extractSecureQrToken(token)).toEqual({ ok: true, token });
  });

  it("blocks revoked and wrong-event credentials", () => {
    expect(
      validateQrCredentialForScan({
        credential: {
          token: "t",
          eventId: "e1",
          participantId: "p1",
          status: "revoked",
        },
      })
    ).toEqual({ ok: false, reason: "revoked" });

    expect(
      validateQrCredentialForScan({
        credential: {
          token: "t",
          eventId: "e1",
          participantId: "p1",
          status: "active",
        },
        expectedEventId: "e2",
      })
    ).toEqual({ ok: false, reason: "wrong_event" });
  });
});

describe("organizerOpsGuards — duplicate concurrent scans", () => {
  it("returns original check-in without duplicating rows", () => {
    const t1 = "2026-12-18T10:00:00.000Z";
    const first = recordAttendanceAtomic([], {
      participantId: "p1",
      eventId: "e1",
      checkedInAt: t1,
    });
    expect(first.alreadyCheckedIn).toBe(false);
    expect(first.rows).toHaveLength(1);

    const second = recordAttendanceAtomic(first.rows, {
      participantId: "p1",
      eventId: "e1",
      checkedInAt: "2026-12-18T10:05:00.000Z",
    });
    expect(second.alreadyCheckedIn).toBe(true);
    expect(second.checkedInAt).toBe(t1);
    expect(second.rows).toHaveLength(1);
  });
});

describe("organizerOpsGuards — certificate eligibility", () => {
  it("requires matching event and verified attendance", () => {
    expect(
      isCertificateEligible({
        participantEventId: "e1",
        eventId: "e2",
        hasAttendance: true,
      })
    ).toEqual({ ok: false, reason: "participant_event_mismatch" });

    expect(
      isCertificateEligible({
        participantEventId: "e1",
        eventId: "e1",
        hasAttendance: false,
      })
    ).toEqual({ ok: false, reason: "attendance_required" });

    expect(
      isCertificateEligible({
        participantEventId: "e1",
        eventId: "e1",
        hasAttendance: true,
      })
    ).toEqual({ ok: true });
  });
});

describe("organizerOpsGuards — email job concurrency", () => {
  it("claims jobs atomically for one worker only", () => {
    const jobs = [
      {
        id: "j1",
        status: "pending",
        leaseOwner: null,
        leaseExpiresAt: null,
        providerMessageId: null,
        attemptCount: 0,
        nextAttemptAt: 0,
        campaignApprovedAt: 1,
        campaignStatus: "approved",
        campaignEventId: "e1",
        jobEventId: "e1",
        eventStatus: "active",
      },
    ];
    const a = claimEmailJobs(jobs, {
      now: 1_000,
      leaseOwner: "worker-a",
      leaseSeconds: 120,
      limit: 10,
    });
    expect(a.claimed).toHaveLength(1);
    expect(a.claimed[0].leaseOwner).toBe("worker-a");

    const b = claimEmailJobs(a.claimed, {
      now: 1_500,
      leaseOwner: "worker-b",
      leaseSeconds: 120,
      limit: 10,
    });
    expect(b.claimed).toHaveLength(0);
  });

  it("never auto-reclaims uncertain or expired processing for resend", () => {
    expect(
      claimEmailJobs(
        [
          {
            id: "j-uncertain",
            status: "uncertain",
            leaseOwner: null,
            leaseExpiresAt: null,
            providerMessageId: null,
            attemptCount: 1,
            nextAttemptAt: 0,
            campaignApprovedAt: 1,
            campaignStatus: "approved",
            campaignEventId: "e1",
            jobEventId: "e1",
            eventStatus: "active",
          },
        ],
        { now: 10_000, leaseOwner: "worker-a", leaseSeconds: 120, limit: 10 }
      ).claimed
    ).toHaveLength(0);

    const parked = parkExpiredProcessingLeases(
      [
        {
          id: "j-expired",
          status: "processing",
          leaseOwner: "dead-worker",
          leaseExpiresAt: 500,
          providerMessageId: null,
          attemptCount: 1,
        },
      ],
      1_000
    );
    expect(parked.parked).toHaveLength(1);
    expect(parked.parked[0].status).toBe("uncertain");

    expect(
      claimEmailJobs(
        [
          {
            id: "j-expired",
            status: "processing",
            leaseOwner: "dead-worker",
            leaseExpiresAt: 500,
            providerMessageId: null,
            attemptCount: 1,
            nextAttemptAt: 0,
            campaignApprovedAt: 1,
            campaignStatus: "approved",
            campaignEventId: "e1",
            jobEventId: "e1",
            eventStatus: "active",
          },
        ],
        { now: 1_000, leaseOwner: "worker-b", leaseSeconds: 120, limit: 10 }
      ).claimed
    ).toHaveLength(0);
  });

  it("respects scheduled_for, campaign approval and event lifecycle", () => {
    const base = {
      id: "j2",
      status: "pending",
      leaseOwner: null,
      leaseExpiresAt: null,
      providerMessageId: null,
      attemptCount: 0,
      nextAttemptAt: 0,
      campaignEventId: "e1",
      jobEventId: "e1",
    };

    expect(
      claimEmailJobs(
        [{ ...base, campaignApprovedAt: null, campaignStatus: "draft", eventStatus: "active" }],
        { now: 1_000, leaseOwner: "w", leaseSeconds: 60, limit: 5 }
      ).claimed
    ).toHaveLength(0);

    expect(
      claimEmailJobs(
        [
          {
            ...base,
            campaignApprovedAt: 1,
            campaignStatus: "scheduled",
            scheduledFor: 5_000,
            eventStatus: "active",
          },
        ],
        { now: 1_000, leaseOwner: "w", leaseSeconds: 60, limit: 5 }
      ).claimed
    ).toHaveLength(0);

    expect(
      claimEmailJobs(
        [
          {
            ...base,
            campaignApprovedAt: 1,
            campaignStatus: "approved",
            eventStatus: "cancelled",
          },
        ],
        { now: 1_000, leaseOwner: "w", leaseSeconds: 60, limit: 5 }
      ).claimed
    ).toHaveLength(0);
  });

  it("never blind-resends after provider message id or ambiguous accept", () => {
    expect(
      shouldBlindResend(
        {
          id: "j1",
          status: "processing",
          leaseOwner: "w",
          leaseExpiresAt: null,
          providerMessageId: "msg_1",
          attemptCount: 1,
        },
        false
      )
    ).toBe(false);

    expect(
      shouldBlindResend(
        {
          id: "j2",
          status: "processing",
          leaseOwner: "w",
          leaseExpiresAt: null,
          providerMessageId: null,
          attemptCount: 1,
        },
        true
      )
    ).toBe(false);

    expect(
      shouldBlindResend(
        {
          id: "j3",
          status: "uncertain",
          leaseOwner: null,
          leaseExpiresAt: null,
          providerMessageId: null,
          attemptCount: 1,
        },
        false
      )
    ).toBe(false);
  });

  it("verifies lease ownership before complete/fail", () => {
    expect(
      verifyLeaseOwner(
        {
          id: "j1",
          status: "processing",
          leaseOwner: "worker-a",
          leaseExpiresAt: 9_999,
          providerMessageId: null,
          attemptCount: 1,
        },
        "worker-a"
      )
    ).toEqual({ ok: true });

    expect(
      verifyLeaseOwner(
        {
          id: "j1",
          status: "processing",
          leaseOwner: "worker-a",
          leaseExpiresAt: 9_999,
          providerMessageId: null,
          attemptCount: 1,
        },
        "worker-b"
      )
    ).toEqual({ ok: false, reason: "lease_owner_mismatch" });
  });

  it("blocks client campaign activation and approved content edits", () => {
    expect(
      canActivateEmailCampaign({
        organizerId: "u1",
        eventOwnerId: "u1",
        eventStatus: "active",
        fromStatus: "draft",
        toStatus: "approved",
        approvedAt: "2026-12-18",
        actorRole: "authenticated",
      })
    ).toEqual({ ok: false, reason: "server_controlled_approval_required" });

    expect(
      canEditCampaignContent({ status: "approved", changingContent: true })
    ).toEqual({ ok: false, reason: "approved_content_locked" });

    expect(canEditCampaignContent({ status: "draft", changingContent: true })).toEqual({
      ok: true,
    });
  });
});

describe("migration 007 / 008 SQL contracts", () => {
  it("removes destructive attendance dedupe and uses read-only preflight abort", () => {
    expect(sql007).not.toMatch(/^\s*delete\s+from\s+public\.attendance/im);
    expect(sql007).not.toMatch(/a\.ctid\s*</i);
    expect(sql007).toMatch(/duplicate attendance \(participant_id,event_id\) group/);
    expect(sqlPreflight).toMatch(/attendance_duplicate_groups/);
  });

  it("initializes events.status without mass UPDATE that trips auth guards", () => {
    expect(sql007).not.toMatch(/update\s+public\.events\s+set\s+status\s*=\s*'active'/i);
    expect(sql007).toMatch(/add column status text default 'active'/i);
    expect(sql007).toMatch(/enforce_organizer_event_guards/);
  });

  it("keeps attendance soft-mode in 007; restrictive cutover is 008 and cascade-safe", () => {
    expect(sql007).toMatch(/trg_attendance_participant_event_match/);
    expect(sql007).toMatch(/008_attendance_write_cutover\.sql/);
    expect(sql007).not.toMatch(/create trigger trg_attendance_service_role_write/);
    expect(sql008).toMatch(/trg_attendance_service_role_write/);
    expect(sql008).toMatch(/Never block DELETE/);
    expect(sql008).toMatch(/before insert or update on public\.attendance/);
    expect(sql008).not.toMatch(/before insert or update or delete on public\.attendance/);
  });

  it("enforces unique attendance, token QR mode, service_role RPCs", () => {
    expect(sql007).toMatch(/attendance_participant_event_uidx/);
    expect(sql007).toMatch(/on conflict \(participant_id, event_id\) do nothing/i);
    expect(sql007).toMatch(/QR token required\. Legacy participant\/event payloads are not accepted/);
    expect(sql007).toMatch(/grant execute on function public\.record_event_attendance[\s\S]*to service_role/i);
    expect(sql007).toMatch(/#variable_conflict use_column/);
    expect(sql007).toMatch(/encode\(gen_random_bytes\(32\), 'hex'\)/);
  });

  it("keeps certificate_issuances cascade-safe without service_role write trigger", () => {
    expect(sql007).toMatch(/drop trigger if exists trg_certificate_issuances_service_role_write/);
    expect(sql007).toMatch(/drop function if exists public\.trg_certificate_issuances_service_role_write/);
    expect(sql007).not.toMatch(/create trigger trg_certificate_issuances_service_role_write/);
    expect(sql007).toMatch(/certificate_id does not belong to this event/);
    expect(sql007).toMatch(/revoke insert, update, delete on table public\.certificate_issuances from authenticated/);
  });

  it("parks expired processing as uncertain; never reclaims for send", () => {
    expect(sql007).toMatch(/park_expired_email_job_leases/);
    expect(sql007).toMatch(/lease_expired_provider_outcome_unknown/);
    expect(sql007).toMatch(/j\.status = 'pending'/);
    expect(sql007).toMatch(/processing \/ uncertain intentionally excluded/);
  });

  it("locks approved campaign content and requires re-approval after reset", () => {
    expect(sql007).toMatch(/Approved campaign content\/scheduling is locked/);
    expect(sql007).toMatch(/reset_email_campaign_to_draft/);
  });

  it("reserves plan quota at send time, not enqueue", () => {
    expect(sql007).toMatch(/Plan quota is enforced at SEND time/);
    expect(sql007).toMatch(/trg_email_jobs_campaign_event_match/);
    expect(sql007).not.toMatch(/create trigger trg_email_jobs_reserve_quota/);
    expect(processEmailJobs).toMatch(/reserve_email_quota/);
    expect(processEmailJobs).toMatch(/p_user_id: eventRow\.user_id/);
    expect(sendEmail).toMatch(/reserve_email_quota\(p_user_id uuid, p_count int/);
    expect(sendEmail).toMatch(/reserved === false/);
  });
});

describe("secure QR export paths + Gemini fidelity", () => {
  it("Design Studio export issues opaque tokens via manage-qr-credentials", () => {
    expect(designerHelpers).toMatch(/issueSecureQrTokens/);
    expect(designerHelpers).toMatch(/manage-qr-credentials/);
    expect(designerHelpers).toMatch(/encodeQrToken/);
    expect(designerHelpers).toMatch(/JSON\.stringify\(\{ token \}\)/);
    expect(designerHelpers).not.toMatch(/encodeQrPayload\(participant\.id, eventId\)/);
  });

  it("Gemini returns only API text and never fabricates on empty/blocked", () => {
    expect(generateContent).toMatch(/never fabricate content/);
    expect(generateContent).toMatch(/empty_candidate/);
    expect(generateContent).toMatch(/Provider returned no usable content/);
    expect(generateContent).not.toMatch(/lorem ipsum/i);
    expect(generateContent).not.toMatch(/fabricated|fake content|placeholder response/i);
  });
});

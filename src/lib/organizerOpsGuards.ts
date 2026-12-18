/** Pure helpers mirroring corrected migration 007 / Edge Function rules (for regression tests). */

export type QrCredential = {
  token: string;
  eventId: string;
  participantId: string;
  status: "active" | "revoked";
};

export type AttendanceRow = {
  participantId: string;
  eventId: string;
  checkedInAt: string;
};

export function extractSecureQrToken(raw: string): { ok: true; token: string } | { ok: false; reason: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, reason: "empty" };
  try {
    const parsed = JSON.parse(trimmed) as { token?: string; participantId?: string; eventId?: string };
    if (parsed.token?.trim()) return { ok: true, token: parsed.token.trim() };
    if (parsed.participantId || parsed.eventId) {
      return { ok: false, reason: "legacy_payload_rejected" };
    }
  } catch {
    if (/^[a-f0-9]{32,}$/i.test(trimmed)) return { ok: true, token: trimmed };
    if (trimmed.startsWith("creavator:")) return { ok: false, reason: "legacy_colon_payload_rejected" };
  }
  return { ok: false, reason: "unrecognised" };
}

export function validateQrCredentialForScan(opts: {
  credential: QrCredential | null;
  expectedEventId?: string;
}): { ok: true } | { ok: false; reason: string } {
  if (!opts.credential) return { ok: false, reason: "unknown_token" };
  if (opts.credential.status !== "active") return { ok: false, reason: "revoked" };
  if (opts.expectedEventId && opts.expectedEventId !== opts.credential.eventId) {
    return { ok: false, reason: "wrong_event" };
  }
  return { ok: true };
}

/** Simulates INSERT ON CONFLICT DO NOTHING attendance semantics. */
export function recordAttendanceAtomic(
  rows: AttendanceRow[],
  next: { participantId: string; eventId: string; checkedInAt: string }
): { rows: AttendanceRow[]; alreadyCheckedIn: boolean; checkedInAt: string } {
  const existing = rows.find(
    (r) => r.participantId === next.participantId && r.eventId === next.eventId
  );
  if (existing) {
    return { rows, alreadyCheckedIn: true, checkedInAt: existing.checkedInAt };
  }
  return {
    rows: [...rows, next],
    alreadyCheckedIn: false,
    checkedInAt: next.checkedInAt,
  };
}

export function isCertificateEligible(opts: {
  participantEventId: string;
  eventId: string;
  hasAttendance: boolean;
}): { ok: true } | { ok: false; reason: string } {
  if (opts.participantEventId !== opts.eventId) {
    return { ok: false, reason: "participant_event_mismatch" };
  }
  if (!opts.hasAttendance) return { ok: false, reason: "attendance_required" };
  return { ok: true };
}

export function canActivateEmailCampaign(opts: {
  organizerId: string;
  eventOwnerId: string;
  eventStatus: string;
  fromStatus: string;
  toStatus: string;
  approvedAt: string | null;
  actorRole?: "authenticated" | "service_role";
}): { ok: true } | { ok: false; reason: string } {
  if (opts.organizerId !== opts.eventOwnerId) {
    return { ok: false, reason: "organizer_must_own_event" };
  }
  if (["approved", "scheduled", "processing"].includes(opts.toStatus)) {
    if (opts.actorRole !== "service_role") {
      return { ok: false, reason: "server_controlled_approval_required" };
    }
    if (["cancelled", "archived"].includes(opts.eventStatus)) {
      return { ok: false, reason: "event_cancelled_or_archived" };
    }
    if (!opts.approvedAt) return { ok: false, reason: "approval_required" };
  }
  return { ok: true };
}

export function canEditCampaignContent(opts: {
  status: string;
  changingContent: boolean;
}): { ok: true } | { ok: false; reason: string } {
  if (
    opts.changingContent &&
    ["approved", "scheduled", "processing"].includes(opts.status)
  ) {
    return { ok: false, reason: "approved_content_locked" };
  }
  return { ok: true };
}

export type EmailJob = {
  id: string;
  status: string;
  leaseOwner: string | null;
  leaseExpiresAt: number | null;
  providerMessageId: string | null;
  attemptCount: number;
  nextAttemptAt?: number;
  scheduledFor?: number | null;
  campaignApprovedAt?: number | null;
  campaignStatus?: string;
  campaignEventId?: string;
  jobEventId?: string;
  eventStatus?: string;
};

/** Park expired processing leases as uncertain — never resend when outcome unknown. */
export function parkExpiredProcessingLeases(
  jobs: EmailJob[],
  now: number
): { parked: EmailJob[]; remaining: EmailJob[] } {
  const parked: EmailJob[] = [];
  const remaining: EmailJob[] = [];
  for (const job of jobs) {
    if (
      job.status === "processing" &&
      job.leaseExpiresAt != null &&
      job.leaseExpiresAt < now &&
      !job.providerMessageId
    ) {
      parked.push({
        ...job,
        status: "uncertain",
        leaseOwner: null,
        leaseExpiresAt: null,
      });
    } else {
      remaining.push(job);
    }
  }
  return { parked, remaining };
}

/** Concurrent claim: pending only. Never reclaim processing/uncertain for send. */
export function claimEmailJobs(
  jobs: EmailJob[],
  opts: {
    now: number;
    leaseOwner: string;
    leaseSeconds: number;
    limit: number;
    maxAttempts?: number;
  }
): { claimed: EmailJob[]; remaining: EmailJob[] } {
  const { remaining: afterPark } = parkExpiredProcessingLeases(jobs, opts.now);
  const claimed: EmailJob[] = [];
  const remaining: EmailJob[] = [];
  const maxAttempts = opts.maxAttempts ?? 5;

  for (const job of afterPark) {
    const leaseExpired = !job.leaseExpiresAt || job.leaseExpiresAt < opts.now;
    const nextReady = (job.nextAttemptAt ?? 0) <= opts.now;
    const scheduleReady = job.scheduledFor == null || job.scheduledFor <= opts.now;
    const campaignOk =
      !!job.campaignApprovedAt &&
      ["approved", "scheduled", "processing"].includes(job.campaignStatus || "") &&
      scheduleReady;
    const eventOk = !["cancelled", "archived"].includes(job.eventStatus || "active");
    const eventMatch =
      !job.campaignEventId || !job.jobEventId || job.campaignEventId === job.jobEventId;
    const pendingClaimable = job.status === "pending" && leaseExpired;

    const claimable =
      pendingClaimable &&
      !job.providerMessageId &&
      job.attemptCount < maxAttempts &&
      nextReady &&
      campaignOk &&
      eventOk &&
      eventMatch &&
      claimed.length < opts.limit;

    if (claimable) {
      claimed.push({
        ...job,
        status: "processing",
        leaseOwner: opts.leaseOwner,
        leaseExpiresAt: opts.now + opts.leaseSeconds * 1000,
        attemptCount: job.attemptCount + 1,
      });
    } else {
      remaining.push(job);
    }
  }
  return { claimed, remaining };
}

export function shouldBlindResend(job: EmailJob, providerAcceptedAmbiguous: boolean): boolean {
  if (job.providerMessageId) return false;
  if (providerAcceptedAmbiguous) return false;
  if (job.status === "uncertain") return false;
  if (job.status === "processing") return false;
  return true;
}

export function verifyLeaseOwner(
  job: EmailJob,
  leaseOwner: string
): { ok: true } | { ok: false; reason: string } {
  if (job.status !== "processing") return { ok: false, reason: "not_processing" };
  if (job.leaseOwner !== leaseOwner) return { ok: false, reason: "lease_owner_mismatch" };
  return { ok: true };
}

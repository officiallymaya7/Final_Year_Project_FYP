/**
 * Organizer-facing QR check-in status messages.
 * Map backend / camera errors to professional copy without weakening validation.
 */

export type ScanFeedbackKind =
  | "ready"
  | "validating"
  | "success"
  | "already"
  | "invalid"
  | "wrong_event"
  | "revoked"
  | "camera"
  | "generic";

export function classifyScanError(message: string | null | undefined): ScanFeedbackKind {
  const m = (message || "").toLowerCase();
  if (!m) return "generic";
  if (/camera|permission|unavailable|notallowed|not allowed|denied/.test(m)) return "camera";
  if (/different event|another event|wrong event|belongs to a different/.test(m)) return "wrong_event";
  if (/revoked/.test(m)) return "revoked";
  if (/invalid|unknown|secure qr|legacy|token required|not accepted/.test(m)) return "invalid";
  return "generic";
}

export function scanFeedbackTitle(kind: ScanFeedbackKind): string {
  switch (kind) {
    case "ready":
      return "Ready to Scan";
    case "validating":
      return "Validating QR Code";
    case "success":
      return "Check-in Successful";
    case "already":
      return "Already Checked In";
    case "invalid":
      return "Invalid QR Code";
    case "wrong_event":
      return "This QR Code Belongs to Another Event";
    case "revoked":
      return "Invalid QR Code";
    case "camera":
      return "Camera Permission Required";
    default:
      return "Unable to Complete Check-in. Please Try Again.";
  }
}

export function scanFeedbackDetail(
  kind: ScanFeedbackKind,
  rawMessage?: string | null
): string {
  switch (kind) {
    case "ready":
      return "Point the camera at a participant ID card QR code.";
    case "validating":
      return "Please wait while we verify this credential.";
    case "success":
      return "Attendance has been recorded.";
    case "already":
      return "This participant is already checked in for this event.";
    case "invalid":
      return "This code is not a valid check-in credential for this event.";
    case "wrong_event":
      return "Switch to the correct event, or ask the participant for the right ID card.";
    case "revoked":
      return "This QR credential is no longer active. Re-issue the ID card if needed.";
    case "camera":
      return "Allow camera access in your browser settings, then try again.";
    default:
      return rawMessage?.trim()
        ? "Something went wrong. Please try again."
        : "Something went wrong. Please try again.";
  }
}

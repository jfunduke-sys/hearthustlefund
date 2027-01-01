import { TEAM_JOIN_CHARSET } from "./team-join-code";

/** Payment campaign purpose. Events add tickets and door check-in. */
export type PaymentCampaignKind = "payment" | "event";

export const PAYMENT_CAMPAIGN_KIND_LABEL: Record<PaymentCampaignKind, string> = {
  payment: "Payment campaign",
  event: "Event",
};

export function isPaymentCampaignKind(value: unknown): value is PaymentCampaignKind {
  return value === "payment" || value === "event";
}

export function paymentCampaignKind(value: unknown): PaymentCampaignKind {
  return value === "event" ? "event" : "payment";
}

/** Admit codes are 8 characters from the same readable charset as join codes. */
export const ADMIT_CODE_LENGTH = 8;
export const ADMIT_CODE_PREFIX = "HHADMIT";

export type EventTicketStatus = "issued" | "checked_in" | "void";

export type EventCheckInResult =
  | "admitted"
  | "already_used"
  | "invalid"
  | "void"
  | "wrong_event"
  | "locked"
  | "confirm_required"
  | "too_early";

export const EVENT_CHECK_IN_RESULT_LABEL: Record<EventCheckInResult, string> = {
  admitted: "Admitted",
  already_used: "Already used",
  invalid: "Not valid",
  void: "Ticket void",
  wrong_event: "Wrong event",
  locked: "Guest not approved",
  confirm_required: "Check student ID",
  too_early: "Not event day yet",
};

export function normalizeAdmitCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function isValidAdmitCodeFormat(raw: string): boolean {
  const n = normalizeAdmitCode(raw);
  if (n.length !== ADMIT_CODE_LENGTH) return false;
  for (const c of n) {
    if (!TEAM_JOIN_CHARSET.includes(c)) return false;
  }
  return true;
}

function randomCharsetIndex(max: number): number {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj?.getRandomValues) {
    const buf = new Uint32Array(1);
    const limit = Math.floor(0x100000000 / max) * max;
    let value = 0;
    do {
      cryptoObj.getRandomValues(buf);
      value = buf[0]!;
    } while (value >= limit);
    return value % max;
  }
  throw new Error("Secure random number generator is not available.");
}

export function generateRandomAdmitCode(): string {
  let out = "";
  for (let i = 0; i < ADMIT_CODE_LENGTH; i++) {
    const idx = randomCharsetIndex(TEAM_JOIN_CHARSET.length);
    out += TEAM_JOIN_CHARSET[idx]!;
  }
  return out;
}

export function formatAdmitCodeDisplay(code: string): string {
  const n = normalizeAdmitCode(code);
  if (n.length !== ADMIT_CODE_LENGTH) return n;
  return `${n.slice(0, 4)}-${n.slice(4)}`;
}

/** QR / scanner payload. Distinct from pay-link URLs. */
export function admitCodeQrPayload(code: string): string {
  return `${ADMIT_CODE_PREFIX}:${normalizeAdmitCode(code)}`;
}

/**
 * Pull an admit code out of a camera scan, plug-in barcode scanner, or typed entry.
 * Accepts HHADMIT:CODE, a /admit/CODE URL, a dashed display code, or the raw code.
 */
export function parseAdmitScanPayload(raw: string): string | null {
  const text = String(raw ?? "").trim();
  if (!text) return null;

  const prefixed = text.toUpperCase().match(/HHADMIT[:\s-]*([A-Z0-9-]{8,12})/);
  if (prefixed?.[1]) {
    const code = normalizeAdmitCode(prefixed[1]);
    return isValidAdmitCodeFormat(code) ? code : null;
  }

  try {
    const url = new URL(text);
    const parts = url.pathname.split("/").filter(Boolean);
    const admitIdx = parts.findIndex((p) => p.toLowerCase() === "admit");
    if (admitIdx >= 0 && parts[admitIdx + 1]) {
      const code = normalizeAdmitCode(decodeURIComponent(parts[admitIdx + 1]!));
      return isValidAdmitCodeFormat(code) ? code : null;
    }
  } catch {
    /* not a URL */
  }

  const pathMatch = text.match(/\/admit\/([A-Za-z0-9-]{8,12})/i);
  if (pathMatch?.[1]) {
    const code = normalizeAdmitCode(pathMatch[1]);
    return isValidAdmitCodeFormat(code) ? code : null;
  }

  const direct = normalizeAdmitCode(text);
  return isValidAdmitCodeFormat(direct) ? direct : null;
}

export function eventCheckInSucceeded(result: EventCheckInResult): boolean {
  return result === "admitted";
}

export const DUPLICATE_EVENT_TICKET_WARNING =
  "This name and email already have a ticket purchase for this event. Look in your email for the ticket. You can still pay if you need another ticket.";

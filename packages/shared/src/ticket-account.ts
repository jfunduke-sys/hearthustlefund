import { parseStudentPassPayload } from "./event-passes";
import {
  isLegacyNumericJoinCode,
  isValidTeamJoinCodeFormat,
  normalizeTeamJoinCode,
} from "./team-join-code";

export const TICKET_RECEIPT_EMAIL_LABEL = "Email for your ticket receipt";
export const TICKET_RECEIPT_EMAIL_REQUIRED =
  "Enter a valid email so we can send your ticket receipt.";
export const EMAIL_COPIES_DESCRIPTION =
  "Off by default. Turn on to email payment links, event signups, free tickets, and fundraiser links. Paid ticket receipts are always emailed.";

export function normalizeTicketReceiptEmail(raw: string | null | undefined): string | null {
  const email = (raw ?? "").trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

/** Participant area on the website. */
export const MY_ACCOUNT_PATH = "/my";
export const MY_EVENTS_PATH = "/my/events";

export function saveTicketPath(billToken: string, mode?: "signin"): string {
  return `/my/save/${encodeURIComponent(billToken)}${mode ? `?mode=${mode}` : ""}`;
}

export type WebJoinTarget =
  | { kind: "student"; code: string }
  | { kind: "code"; code: string; preferPayment: boolean }
  | { kind: "fundraiser"; slug: string }
  | { kind: "ticket"; token: string };

function joinCode(raw: string): string | null {
  if (isValidTeamJoinCodeFormat(raw)) return normalizeTeamJoinCode(raw);
  if (/^\d{6}$/.test(raw.trim()) && isLegacyNumericJoinCode(raw)) return raw.trim();
  return null;
}

/** Reads a typed code or pasted link on the website's Enter Code page. */
export function parseWebJoinInput(raw: string): WebJoinTarget | null {
  const value = raw.trim();
  if (!value) return null;
  const student = parseStudentPassPayload(value);
  if (student) return { kind: "student", code: student };

  if (!value.includes("/")) {
    const code = joinCode(value);
    return code ? { kind: "code", code, preferPayment: false } : null;
  }
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value.replace(/^\/+/, "")}`);
    const parts = url.pathname.split("/").filter(Boolean).map((p) => decodeURIComponent(p));
    if (parts[0] === "pay" && parts[1] === "join" && parts[2]) {
      const code = joinCode(parts[2]);
      return code ? { kind: "code", code, preferPayment: true } : null;
    }
    if (parts[0] === "pay" && parts[1] && parts[1] !== "join") return { kind: "ticket", token: parts[1] };
    if (parts[0] === "my" && parts[1] === "save" && parts[2]) return { kind: "ticket", token: parts[2] };
    if (parts[0] === "join" && parts[1]) return { kind: "fundraiser", slug: parts[1] };
  } catch {
    /* not a link */
  }
  return null;
}

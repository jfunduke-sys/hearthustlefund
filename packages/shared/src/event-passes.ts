import { TEAM_JOIN_CHARSET } from "./team-join-code";

/** Rules shared by web and mobile for double tickets and Free Student Passes. */

export type EventPassKind = "standard" | "double_main" | "double_guest" | "student";
export type GuestApprovalStatus = "pending" | "approved" | "declined";

export const FREE_STUDENT_PASS_LABEL = "FREE STUDENT PASS";
export const FREE_STUDENT_PASS_NAME = "Free Student Pass";
export const OUTSIDE_GUEST_BADGE = "Outside Guest";
export const STUDENT_ID_NOTE = "Bring your student ID to the door. Staff will check it when you arrive.";
export const CHECK_STUDENT_ID_PROMPT = "Check student ID";

export const GUEST_APPROVAL_LABEL: Record<GuestApprovalStatus, string> = {
  pending: "Pending Approval",
  approved: "Approved",
  declined: "Declined",
};

/** Matches the minimum card checkout amount. */
export const MIN_DOUBLE_TICKET_PRICE = 5;
const MAX_DOUBLE_TICKET_PRICE = 100000;

export type EventPassSettingsInput = {
  doubleEnabled?: boolean;
  doublePrice?: number | string | null;
  doubleMemo?: string | null;
  studentEnabled?: boolean;
  studentCap?: number | string | null;
};

export type EventPassSettings = {
  doubleEnabled: boolean;
  doublePrice: number | null;
  /** Organizer note for outside guests awaiting approval. Undefined keeps the saved memo. */
  doubleMemo?: string | null;
  studentEnabled: boolean;
  studentCap: number | null;
};

export const DEFAULT_EVENT_PASS_SETTINGS: EventPassSettings = {
  doubleEnabled: false,
  doublePrice: null,
  studentEnabled: false,
  studentCap: null,
};

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

export function parseDoubleTicketPrice(raw: unknown): Parsed<number> {
  const text = raw == null ? "" : String(raw).trim().replace(/^\$/, "");
  if (!text) return { ok: false, error: "Enter the double ticket price." };
  if (!/^\d+(\.\d{1,2})?$|^\.\d{1,2}$/.test(text)) {
    return { ok: false, error: "Enter a valid double ticket price, such as 40.00." };
  }
  const price = Number(text);
  if (!Number.isFinite(price) || price <= 0) {
    return { ok: false, error: "The double ticket price must be more than $0." };
  }
  if (price < MIN_DOUBLE_TICKET_PRICE) {
    return {
      ok: false,
      error: `Enter a double ticket price of at least $${MIN_DOUBLE_TICKET_PRICE}.`,
    };
  }
  if (price > MAX_DOUBLE_TICKET_PRICE) {
    return { ok: false, error: "Enter a lower double ticket price." };
  }
  return { ok: true, value: Math.round(price * 100) / 100 };
}

export function parseStudentPassCap(raw: unknown): Parsed<number | null> {
  const text = raw == null ? "" : String(raw).trim();
  if (!text) return { ok: true, value: null };
  const cap = Number(text);
  if (!/^\d+$/.test(text) || cap < 1 || cap > 1000000) {
    return {
      ok: false,
      error: "Enter a Free Student Pass limit of at least 1, or leave it blank.",
    };
  }
  return { ok: true, value: cap };
}

export const MAX_DOUBLE_MEMO_LENGTH = 500;
export const DOUBLE_MEMO_HEADING = "Before approval";
export const TICKET_CHOICE_AT_CHECKOUT = "You'll choose Single or Double at checkout.";

/** Keeps line breaks and trims extra blank space. */
export function parseDoubleMemo(raw: unknown): Parsed<string | null> {
  const text = (typeof raw === "string" ? raw : "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (text.length > MAX_DOUBLE_MEMO_LENGTH) {
    return { ok: false, error: `Keep the approval memo to ${MAX_DOUBLE_MEMO_LENGTH} characters or fewer.` };
  }
  return { ok: true, value: text || null };
}

export type MemoPart = { text: string; href?: string };

/** Splits a memo so web links in it can be tapped. */
export function memoParts(memo: string): MemoPart[] {
  const parts: MemoPart[] = [];
  let last = 0;
  const re = /(?:https?:\/\/|www\.)[^\s<>"]+/gi;
  for (let m = re.exec(memo); m; m = re.exec(memo)) {
    const link = m[0].replace(/[.,;:!?)\]]+$/, "");
    if (m.index > last) parts.push({ text: memo.slice(last, m.index) });
    parts.push({ text: link, href: /^www\./i.test(link) ? `https://${link}` : link });
    last = m.index + link.length;
  }
  if (last < memo.length) parts.push({ text: memo.slice(last) });
  return parts;
}

export function parseEventPassSettings(
  input: EventPassSettingsInput | null | undefined,
  event: { kind: string; amountDue: number }
): Parsed<EventPassSettings> {
  const doubleEnabled = input?.doubleEnabled === true;
  const studentEnabled = input?.studentEnabled === true;
  if (!doubleEnabled && !studentEnabled) {
    return { ok: true, value: { ...DEFAULT_EVENT_PASS_SETTINGS } };
  }
  if (event.kind !== "event" || !(event.amountDue > 0)) {
    return {
      ok: false,
      error: doubleEnabled
        ? "Double tickets are only available on paid events."
        : "The Free Student Pass is only available on paid events.",
    };
  }
  let doublePrice: number | null = null;
  let memo: { doubleMemo?: string | null } = {};
  if (doubleEnabled) {
    const price = parseDoubleTicketPrice(input?.doublePrice);
    if (!price.ok) return price;
    doublePrice = price.value;
    if (input?.doubleMemo !== undefined) {
      const parsedMemo = parseDoubleMemo(input.doubleMemo);
      if (!parsedMemo.ok) return parsedMemo;
      memo = { doubleMemo: parsedMemo.value };
    }
  }
  let studentCap: number | null = null;
  if (studentEnabled) {
    const cap = parseStudentPassCap(input?.studentCap);
    if (!cap.ok) return cap;
    studentCap = cap.value;
  }
  return { ok: true, value: { doubleEnabled, doublePrice, ...memo, studentEnabled, studentCap } };
}

export function cleanPassText(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
}

export function splitPassName(full: string | null | undefined): {
  firstName: string;
  lastName: string;
} {
  const parts = cleanPassText(full).split(" ").filter(Boolean);
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") };
}

export type GuestDetailsInput = {
  firstName?: string | null;
  lastName?: string | null;
  outsideSchool?: boolean | null;
  school?: string | null;
};

export type GuestDetails = {
  firstName: string;
  lastName: string;
  outsideSchool: boolean;
  school: string | null;
};

export function parseGuestDetails(input: GuestDetailsInput | null | undefined): Parsed<GuestDetails> {
  const firstName = cleanPassText(input?.firstName);
  const lastName = cleanPassText(input?.lastName);
  if (!firstName || !lastName) {
    return { ok: false, error: "Enter the guest's first and last name." };
  }
  if (firstName.length > 60 || lastName.length > 60) {
    return { ok: false, error: "The guest's name is too long." };
  }
  const outsideSchool = input?.outsideSchool === true;
  const school = outsideSchool ? cleanPassText(input?.school) : "";
  if (outsideSchool && school.length < 2) {
    return { ok: false, error: "Enter the guest's school name." };
  }
  if (school.length > 120) return { ok: false, error: "The school name is too long." };
  return {
    ok: true,
    value: { firstName, lastName, outsideSchool, school: outsideSchool ? school : null },
  };
}

export function parseAttendingStudentName(raw: unknown): Parsed<string> {
  const name = cleanPassText(raw);
  const { firstName, lastName } = splitPassName(name);
  if (!firstName || !lastName) {
    return { ok: false, error: "Enter the attending student's first and last name." };
  }
  if (name.length > 120) return { ok: false, error: "The attending student's name is too long." };
  return { ok: true, value: name };
}

export function guestDetailsChanged(a: GuestDetails, b: GuestDetails): boolean {
  return (
    a.firstName !== b.firstName ||
    a.lastName !== b.lastName ||
    a.outsideSchool !== b.outsideSchool ||
    (a.school ?? "") !== (b.school ?? "")
  );
}

export function isPassLocked(approval: string | null | undefined): boolean {
  return approval === "pending" || approval === "declined";
}

/** Whether a pass can be used at the door and for the light show. */
export function isPassUsable(pass: { status: string; approvalStatus?: string | null }): boolean {
  return pass.status !== "void" && !isPassLocked(pass.approvalStatus);
}

export function linkedPersonLabel(kind: EventPassKind, linkedName: string | null | undefined): string | null {
  if (!linkedName) return null;
  if (kind === "double_guest") return `Guest of ${linkedName}`;
  if (kind === "double_main") return `Attending with ${linkedName}`;
  return null;
}

/** What organizers and door staff see about a double or student pass. */
export type EventPassDetails = {
  kind: EventPassKind;
  holderName: string;
  linkedName: string | null;
  outsideGuest: boolean;
  school: string | null;
  approvalStatus: GuestApprovalStatus | null;
};

/** What the pass holder sees. The admit code is withheld while the pass is unusable. */
export type PublicEventPass = EventPassDetails & {
  token: string;
  status: string;
  admitCode: string | null;
  passPath: string;
  qrSrc: string | null;
  lightShowPath: string | null;
  /** Organizer note, present only while this guest awaits approval. */
  approvalMemo?: string | null;
};

/** The organizer memo for a group of passes, shown once above them. */
export function groupApprovalMemo(passes: PublicEventPass[], ended = false): string | null {
  if (ended) return null;
  return passes.find((p) => p.approvalMemo && p.approvalStatus === "pending" && p.status === "issued")?.approvalMemo ?? null;
}

export type PublicEventPassGroup = {
  campaignTitle: string;
  organizationName: string;
  eventDateLabel?: string | null;
  eventEnded?: boolean;
  passes: PublicEventPass[];
};

export function eventPassPath(token: string): string {
  return `/pass/${encodeURIComponent(token)}`;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const TOKEN_RE = new RegExp(`^${UUID}$`, "i");
const SHOW_RE = new RegExp(`^pass-(${UUID})$`, "i");

export function isEventPassToken(raw: string): boolean {
  return TOKEN_RE.test(raw);
}

/** Light show links for these passes carry the pass, so access can be rechecked. */
export function passLightShowCode(token: string): string {
  return `pass-${token}`;
}

export function parsePassLightShowCode(raw: string): string | null {
  return SHOW_RE.exec(String(raw ?? ""))?.[1]?.toLowerCase() ?? null;
}

/** Nine characters, distinct from 7-character join codes and 8-character admit codes. */
export const STUDENT_PASS_CODE_LENGTH = 9;

export function normalizeStudentPassCode(raw: string): string {
  return String(raw ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function isStudentPassCodeFormat(raw: string): boolean {
  const text = String(raw ?? "").trim();
  if (!/^[A-Za-z0-9\s-]+$/.test(text)) return false;
  const code = normalizeStudentPassCode(text);
  if (code.length !== STUDENT_PASS_CODE_LENGTH) return false;
  for (const c of code) if (!TEAM_JOIN_CHARSET.includes(c)) return false;
  return true;
}

export function formatStudentPassCode(code: string): string {
  const n = normalizeStudentPassCode(code);
  return n.length === STUDENT_PASS_CODE_LENGTH
    ? `${n.slice(0, 3)}-${n.slice(3, 6)}-${n.slice(6)}`
    : n;
}

export function studentPassClaimPath(code: string): string {
  return `/student-pass/${encodeURIComponent(normalizeStudentPassCode(code))}`;
}

/** Accepts a typed code or a /student-pass/CODE link. */
export function parseStudentPassPayload(raw: string | null | undefined): string | null {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  const link = text.match(/(?:^|\/)student-pass\/([A-Za-z0-9-]{9,11})(?:[/?#]|$)/);
  const candidate = link?.[1] ?? text;
  return isStudentPassCodeFormat(candidate) ? normalizeStudentPassCode(candidate) : null;
}

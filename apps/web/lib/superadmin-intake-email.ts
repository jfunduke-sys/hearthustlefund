import {
  formatDisplayDate,
  formatDisplayDateTime,
  normalizePaymentEntityKey,
  paymentEntitiesLikelyMatch,
} from "@heart-and-hustle/shared";

export const DEFAULT_SUPERADMIN_INTAKE_NOTIFY_EMAIL =
  "jason.fundukian@hearthustlefund.com";

export const INTAKE_SUBJECT_PREFIX = "[H&H Intake]";

export type IntakeRequestKind =
  | "fundraiser"
  | "organization_registration"
  | "payment_collection";

export type IntakeMatchKind =
  | "org_account"
  | "payment_request"
  | "fundraiser_request";

export type IntakeMatchRecord = {
  kind: IntakeMatchKind;
  id: string;
  name: string;
  district: string | null;
  city: string | null;
  state: string | null;
  email: string | null;
  status: string;
};

export type FundraiserIntakeEmailInput = {
  requestId: string;
  status: string;
  schoolName: string;
  district: string;
  activity: string;
  contactName: string;
  email: string;
  phone: string;
  city: string;
  state: string;
  startDate: string;
  endDate: string;
  estimatedGoal: number | null;
  signerName: string;
  signerTitle: string;
  notes: string | null;
  submittedAt: string;
  riskFlags: string[];
};

export type PaymentIntakeEmailInput = {
  kind: "organization_registration" | "payment_collection";
  requestId: string;
  status: string;
  organizationName: string;
  district: string;
  contactName: string;
  title: string;
  email: string;
  phone: string;
  city: string;
  state: string;
  program: string | null;
  notes: string | null;
  submittedAt: string;
  riskFlags: string[];
};

export type BuiltIntakeEmail = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

type IntakeEnv = Record<string, string | undefined>;

export function getSuperAdminIntakeNotifyEmail(
  env: IntakeEnv = process.env
): string {
  const configured = env.SUPERADMIN_INTAKE_NOTIFY_EMAIL?.trim();
  return configured || DEFAULT_SUPERADMIN_INTAKE_NOTIFY_EMAIL;
}

export function getSuperAdminIntakeAdminUrl(env: IntakeEnv = process.env): string {
  const base =
    env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, "") ||
    "https://www.hearthustlefund.com";
  return `${base}/admin`;
}

function dash(value: string | null | undefined): string {
  const trimmed = String(value ?? "").trim();
  return trimmed || "none";
}

function singleLine(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function cityState(city: string, state: string): string {
  const c = singleLine(city);
  const s = singleLine(state);
  if (c && s) return `${c}, ${s}`;
  return c || s || "none";
}

function formatGoal(goal: number | null): string {
  if (goal == null || !Number.isFinite(goal)) return "none";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(goal);
}

function formatDates(start: string, end: string): string {
  const a = formatDisplayDate(start);
  const b = formatDisplayDate(end);
  if (a === "—" && b === "—") return "none";
  if (a !== "—" && b !== "—") return `${a} to ${b}`;
  return a !== "—" ? a : b;
}

function formatSigner(name: string, title: string): string {
  const n = singleLine(name);
  const t = singleLine(title);
  if (n && t) return `${n}, ${t}`;
  return n || t || "none";
}

function formatFlags(flags: string[]): string {
  const cleaned = flags.map((f) => singleLine(f)).filter(Boolean);
  return cleaned.length ? cleaned.join("; ") : "none detected";
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderText(fields: Array<[string, string]>): string {
  return fields.map(([label, value]) => `${label}: ${value}`).join("\n");
}

function renderHtml(
  title: string,
  fields: Array<[string, string]>,
  adminUrl: string
): string {
  const rows = fields
    .map(([label, value]) => {
      const cell =
        label === "SuperAdmin URL"
          ? `<a href="${escapeHtml(adminUrl)}">${escapeHtml(value)}</a>`
          : escapeHtml(value);
      return `<tr><th align="left" style="padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">${escapeHtml(
        label
      )}</th><td style="padding:4px 0;">${cell}</td></tr>`;
    })
    .join("");
  return `<!DOCTYPE html><html><body><p>${escapeHtml(
    title
  )}</p><table>${rows}</table></body></html>`;
}

function paymentTypeLabel(
  kind: "organization_registration" | "payment_collection"
): string {
  return kind === "organization_registration"
    ? "Organization registration (Main Organizer)"
    : "Payment collection request";
}

export function buildFundraiserIntakeEmail(
  input: FundraiserIntakeEmailInput,
  to = getSuperAdminIntakeNotifyEmail(),
  adminUrl = getSuperAdminIntakeAdminUrl()
): BuiltIntakeEmail {
  const school = singleLine(input.schoolName) || "Unknown school";
  const activity = singleLine(input.activity) || "Unknown activity";
  const subject = `${INTAKE_SUBJECT_PREFIX} New fundraiser request — ${school} — ${activity}`;
  const fields: Array<[string, string]> = [
    ["Type", "Fundraiser - Illinois only"],
    ["Request ID", singleLine(input.requestId) || "none"],
    ["Status", singleLine(input.status) || "pending"],
    ["Organization / School", school],
    ["District", dash(input.district)],
    ["Activity", activity],
    ["Contact", dash(input.contactName)],
    ["Email", dash(input.email)],
    ["Phone", dash(input.phone)],
    ["City/State", cityState(input.city, input.state)],
    ["Dates", formatDates(input.startDate, input.endDate)],
    ["Estimated Goal", formatGoal(input.estimatedGoal)],
    ["Signer", formatSigner(input.signerName, input.signerTitle)],
    ["Notes", dash(singleLine(input.notes))],
    ["Submitted At", formatDisplayDateTime(input.submittedAt)],
    ["SuperAdmin URL", adminUrl],
    ["Duplicate / Risk Flags", formatFlags(input.riskFlags)],
  ];
  return {
    to,
    subject,
    text: renderText(fields),
    html: renderHtml(subject, fields, adminUrl),
  };
}

export function buildPaymentIntakeEmail(
  input: PaymentIntakeEmailInput,
  to = getSuperAdminIntakeNotifyEmail(),
  adminUrl = getSuperAdminIntakeAdminUrl()
): BuiltIntakeEmail {
  const org = singleLine(input.organizationName) || "Unknown organization";
  const isRegistration = input.kind === "organization_registration";
  const subject = isRegistration
    ? `${INTAKE_SUBJECT_PREFIX} New organization registration — ${org}`
    : `${INTAKE_SUBJECT_PREFIX} New payment-collection request — ${org}`;
  const program =
    singleLine(input.program) ||
    (isRegistration ? "Organization Account" : "none");
  const fields: Array<[string, string]> = [
    ["Type", paymentTypeLabel(input.kind)],
    ["Request ID", singleLine(input.requestId) || "none"],
    ["Status", singleLine(input.status) || "pending"],
    ["Organization", org],
    ["District / Legal Entity", dash(input.district)],
    ["Contact", dash(input.contactName)],
    ["Title", dash(input.title)],
    ["Email", dash(input.email)],
    ["Phone", dash(input.phone)],
    ["City/State", cityState(input.city, input.state)],
    ["Program", program],
    ["Notes", dash(singleLine(input.notes))],
    ["Submitted At", formatDisplayDateTime(input.submittedAt)],
    ["SuperAdmin URL", adminUrl],
    ["Duplicate / Risk Flags", formatFlags(input.riskFlags)],
  ];
  return {
    to,
    subject,
    text: renderText(fields),
    html: renderHtml(subject, fields, adminUrl),
  };
}

function emailsMatch(a: string | null | undefined, b: string | null | undefined) {
  const left = String(a ?? "")
    .trim()
    .toLowerCase();
  const right = String(b ?? "")
    .trim()
    .toLowerCase();
  return Boolean(left && right && left === right);
}

function fundraiserSchoolMatch(
  candidate: { name: string; city: string; state: string },
  record: IntakeMatchRecord
): boolean {
  const nameA = normalizePaymentEntityKey(candidate.name);
  const nameB = normalizePaymentEntityKey(record.name);
  if (!nameA || !nameB || nameA !== nameB) return false;

  const cityA = normalizePaymentEntityKey(candidate.city);
  const cityB = normalizePaymentEntityKey(record.city ?? "");
  if (cityA && cityB && cityA !== cityB) return false;

  const stateA = normalizePaymentEntityKey(candidate.state);
  const stateB = normalizePaymentEntityKey(record.state ?? "");
  if (stateA && stateB && stateA !== stateB) return false;

  return true;
}

function matchKindLabel(kind: IntakeMatchKind): string {
  if (kind === "org_account") return "Organization Account";
  if (kind === "payment_request") return "payment request";
  return "fundraiser request";
}

function notesMentionExistingAccount(notes: string | null | undefined): boolean {
  const text = String(notes ?? "");
  if (!text.trim()) return false;
  return /existing\s+(org(anization)?\s+)?account|already\s+(have|has|registered|an account)|linked payment account|organization account/i.test(
    text
  );
}

export function evaluateIntakeRiskFlags(input: {
  kind: IntakeRequestKind;
  email: string;
  organizationName: string;
  district: string;
  city: string;
  state: string;
  phone: string;
  signerName: string;
  signerTitle: string;
  notes: string | null;
  matches: IntakeMatchRecord[];
}): string[] {
  const flags: string[] = [];
  const seen = new Set<string>();

  const push = (flag: string) => {
    if (seen.has(flag)) return;
    seen.add(flag);
    flags.push(flag);
  };

  for (const match of input.matches) {
    if (emailsMatch(input.email, match.email)) {
      push(
        `Matching admin email on ${matchKindLabel(match.kind)} "${singleLine(
          match.name
        ) || match.id}" (${singleLine(match.status) || "unknown"})`
      );
    }

    const paymentLike =
      input.kind !== "fundraiser" &&
      paymentEntitiesLikelyMatch(
        {
          organizationName: input.organizationName,
          schoolDistrict: input.district,
          schoolState: input.state,
          schoolCity: input.city,
        },
        {
          organizationName: match.name,
          schoolDistrict: match.district ?? match.name,
          schoolState: match.state,
          schoolCity: match.city,
        }
      );
    const fundraiserLike =
      input.kind === "fundraiser" &&
      fundraiserSchoolMatch(
        {
          name: input.organizationName,
          city: input.city,
          state: input.state,
        },
        match
      );

    if (paymentLike || fundraiserLike) {
      const place = cityState(match.city ?? "", match.state ?? "");
      push(
        `Matching organization name + city/state with ${matchKindLabel(
          match.kind
        )} "${singleLine(match.name) || match.id}" (${place})`
      );
    }
  }

  if (input.kind === "fundraiser") {
    const state = singleLine(input.state).toUpperCase();
    if (state && state !== "IL") {
      push(`Fundraiser state is ${state}, not IL`);
    }
  }

  if (String(input.phone ?? "").replace(/\D/g, "").length < 10) {
    push("Missing phone");
  }
  if (!singleLine(input.signerName)) {
    push("Missing signer name");
  }
  if (!singleLine(input.signerTitle)) {
    push("Missing signer title");
  }
  if (notesMentionExistingAccount(input.notes)) {
    push("Notes mention an existing account");
  }

  return flags;
}

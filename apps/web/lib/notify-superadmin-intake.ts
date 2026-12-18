import { createAdminClient } from "@/lib/supabase/admin";
import { sendTransactionalEmail } from "@/lib/send-transactional-email";
import {
  buildFundraiserIntakeEmail,
  buildPaymentIntakeEmail,
  evaluateIntakeRiskFlags,
  getSuperAdminIntakeAdminUrl,
  getSuperAdminIntakeNotifyEmail,
  type FundraiserIntakeEmailInput,
  type IntakeMatchRecord,
  type PaymentIntakeEmailInput,
} from "@/lib/superadmin-intake-email";

export const INTAKE_EMAIL_TIMEOUT_MS = 8000;

export type FundraiserIntakeNotifyInput = Omit<
  FundraiserIntakeEmailInput,
  "riskFlags" | "status"
> & { status?: string };

export type PaymentIntakeNotifyInput = Omit<
  PaymentIntakeEmailInput,
  "riskFlags" | "status"
> & { status?: string; signerName: string };

type NotifyDeps = {
  sendEmail?: typeof sendTransactionalEmail;
  loadMatches?: (opts: {
    excludePaymentRequestId?: string;
    excludeSchoolRequestId?: string;
  }) => Promise<IntakeMatchRecord[]>;
  logError?: (message: string, error?: unknown) => void;
  timeoutMs?: number;
};

function logIntakeError(message: string, error?: unknown) {
  if (error !== undefined) {
    console.error(`[superadmin-intake-email] ${message}`, error);
    return;
  }
  console.error(`[superadmin-intake-email] ${message}`);
}

function throwIfQueryError(
  label: string,
  error: { message?: string } | null | undefined
) {
  if (error) {
    throw new Error(`${label}: ${error.message || "query failed"}`);
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`timed out after ${ms}ms`));
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function loadIntakeMatchRecords(opts: {
  excludePaymentRequestId?: string;
  excludeSchoolRequestId?: string;
}): Promise<IntakeMatchRecord[]> {
  const admin = createAdminClient();
  const matches: IntakeMatchRecord[] = [];

  const [accountsRes, paymentRequestsRes, schoolRequestsRes] = await Promise.all([
    admin
      .from("payment_accounts")
      .select(
        "id, organization_name, school_state, status, payment_request_id, owner_id"
      )
      .in("status", ["active", "suspended"]),
    admin
      .from("payment_requests")
      .select(
        "id, organization_name, school_district, school_city, school_state, status, admin_email"
      )
      .in("status", ["pending", "approved"]),
    admin
      .from("school_requests")
      .select(
        "id, school_name, school_district, school_city, school_state, status, admin_email"
      )
      .in("status", ["pending", "paperwork_sent", "approved"]),
  ]);

  throwIfQueryError("payment_accounts lookup", accountsRes.error);
  throwIfQueryError("payment_requests lookup", paymentRequestsRes.error);
  throwIfQueryError("school_requests lookup", schoolRequestsRes.error);

  const accounts = accountsRes.data;
  const paymentRequests = paymentRequestsRes.data;
  const schoolRequests = schoolRequestsRes.data;

  const requestById = new Map(
    (paymentRequests ?? []).map((r) => [r.id as string, r])
  );
  const linkedIds: string[] = [];
  for (const account of accounts ?? []) {
    const id = account.payment_request_id as string | null;
    if (id && !requestById.has(id)) linkedIds.push(id);
  }
  if (linkedIds.length > 0) {
    const linkedRes = await admin
      .from("payment_requests")
      .select(
        "id, organization_name, school_district, school_city, school_state, status, admin_email"
      )
      .in("id", linkedIds);
    throwIfQueryError("linked payment_requests lookup", linkedRes.error);
    for (const row of linkedRes.data ?? []) {
      requestById.set(row.id as string, row);
    }
  }

  const accountIds = (accounts ?? [])
    .map((a) => a.id as string)
    .filter(Boolean);
  const emailsByAccount = new Map<string, string[]>();
  if (accountIds.length > 0) {
    const membersRes = await admin
      .from("payment_account_members")
      .select("payment_account_id, email")
      .in("payment_account_id", accountIds);
    throwIfQueryError("payment_account_members lookup", membersRes.error);
    for (const member of membersRes.data ?? []) {
      const accountId = member.payment_account_id as string;
      const email = String(member.email ?? "")
        .trim()
        .toLowerCase();
      if (!accountId || !email) continue;
      const list = emailsByAccount.get(accountId) ?? [];
      list.push(email);
      emailsByAccount.set(accountId, list);
    }
  }

  for (const account of accounts ?? []) {
    const linked = account.payment_request_id
      ? requestById.get(account.payment_request_id as string)
      : undefined;
    const emails = new Set(emailsByAccount.get(account.id as string) ?? []);
    const linkedEmail = String(linked?.admin_email ?? "")
      .trim()
      .toLowerCase();
    if (linkedEmail) emails.add(linkedEmail);
    const emailList = emails.size > 0 ? Array.from(emails) : [null];
    for (const email of emailList) {
      matches.push({
        kind: "org_account",
        id: account.id as string,
        name: String(account.organization_name ?? ""),
        district:
          (linked?.school_district as string | null) ??
          String(account.organization_name ?? ""),
        city: (linked?.school_city as string | null) ?? null,
        state:
          (account.school_state as string | null) ??
          (linked?.school_state as string | null) ??
          null,
        email,
        status: String(account.status ?? ""),
      });
    }
  }

  for (const request of paymentRequests ?? []) {
    if (
      opts.excludePaymentRequestId &&
      request.id === opts.excludePaymentRequestId
    ) {
      continue;
    }
    matches.push({
      kind: "payment_request",
      id: request.id as string,
      name: String(request.organization_name ?? ""),
      district: (request.school_district as string | null) ?? null,
      city: (request.school_city as string | null) ?? null,
      state: (request.school_state as string | null) ?? null,
      email: (request.admin_email as string | null) ?? null,
      status: String(request.status ?? ""),
    });
  }

  for (const request of schoolRequests ?? []) {
    if (
      opts.excludeSchoolRequestId &&
      request.id === opts.excludeSchoolRequestId
    ) {
      continue;
    }
    matches.push({
      kind: "fundraiser_request",
      id: request.id as string,
      name: String(request.school_name ?? ""),
      district: (request.school_district as string | null) ?? null,
      city: (request.school_city as string | null) ?? null,
      state: (request.school_state as string | null) ?? null,
      email: (request.admin_email as string | null) ?? null,
      status: String(request.status ?? ""),
    });
  }

  return matches;
}

async function sendBuiltEmail(
  built: { to: string; subject: string; text: string; html: string },
  deps: NotifyDeps
) {
  const sendEmail = deps.sendEmail ?? sendTransactionalEmail;
  const logError = deps.logError ?? logIntakeError;
  const timeoutMs = deps.timeoutMs ?? INTAKE_EMAIL_TIMEOUT_MS;
  const result = await withTimeout(
    sendEmail({
      to: built.to,
      subject: built.subject,
      text: built.text,
      html: built.html,
    }),
    timeoutMs
  );
  if (!result.ok) {
    logError(
      result.skipped
        ? `Skipped SuperAdmin intake email: ${result.error}`
        : `Failed to send SuperAdmin intake email: ${result.error}`
    );
  }
}

export async function notifySuperAdminOfFundraiserIntake(
  input: FundraiserIntakeNotifyInput,
  deps: NotifyDeps = {}
): Promise<void> {
  const logError = deps.logError ?? logIntakeError;
  try {
    let flags: string[] = [];
    try {
      const loadMatches = deps.loadMatches ?? loadIntakeMatchRecords;
      const matches = await loadMatches({
        excludeSchoolRequestId: input.requestId,
      });
      flags = evaluateIntakeRiskFlags({
        kind: "fundraiser",
        email: input.email,
        organizationName: input.schoolName,
        district: input.district,
        city: input.city,
        state: input.state,
        phone: input.phone,
        signerName: input.signerName,
        signerTitle: input.signerTitle,
        notes: input.notes,
        matches,
      });
    } catch (error) {
      logError("Duplicate/risk lookup failed for fundraiser intake", error);
      flags = ["lookup failed — review in SuperAdmin"];
    }

    const built = buildFundraiserIntakeEmail(
      {
        ...input,
        status: input.status ?? "pending",
        riskFlags: flags,
      },
      getSuperAdminIntakeNotifyEmail(),
      getSuperAdminIntakeAdminUrl()
    );
    await sendBuiltEmail(built, deps);
  } catch (error) {
    logError("Fundraiser intake SuperAdmin notification failed", error);
  }
}

export async function notifySuperAdminOfPaymentIntake(
  input: PaymentIntakeNotifyInput,
  deps: NotifyDeps = {}
): Promise<void> {
  const logError = deps.logError ?? logIntakeError;
  try {
    let flags: string[] = [];
    try {
      const loadMatches = deps.loadMatches ?? loadIntakeMatchRecords;
      const matches = await loadMatches({
        excludePaymentRequestId: input.requestId,
      });
      flags = evaluateIntakeRiskFlags({
        kind: input.kind,
        email: input.email,
        organizationName: input.organizationName,
        district: input.district,
        city: input.city,
        state: input.state,
        phone: input.phone,
        signerName: input.signerName,
        signerTitle: input.title,
        notes: input.notes,
        matches,
      });
    } catch (error) {
      logError("Duplicate/risk lookup failed for payment intake", error);
      flags = ["lookup failed — review in SuperAdmin"];
    }

    const built = buildPaymentIntakeEmail(
      {
        ...input,
        status: input.status ?? "pending",
        riskFlags: flags,
      },
      getSuperAdminIntakeNotifyEmail(),
      getSuperAdminIntakeAdminUrl()
    );
    await sendBuiltEmail(built, deps);
  } catch (error) {
    logError("Payment intake SuperAdmin notification failed", error);
  }
}

import { createAdminClient } from "@/lib/supabase/admin";
import { sendTransactionalEmail } from "@/lib/send-transactional-email";
import {
  buildFundraiserIntakeEmail,
  buildPaymentIntakeEmail,
  evaluateIntakeRiskFlags,
  getSuperAdminIntakeNotifyEmail,
  type FundraiserIntakeEmailInput,
  type IntakeMatchRecord,
  type PaymentIntakeEmailInput,
} from "@/lib/superadmin-intake-email";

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
};

function logIntakeError(message: string, error?: unknown) {
  if (error !== undefined) {
    console.error(`[superadmin-intake-email] ${message}`, error);
    return;
  }
  console.error(`[superadmin-intake-email] ${message}`);
}

async function loadIntakeMatchRecords(opts: {
  excludePaymentRequestId?: string;
  excludeSchoolRequestId?: string;
}): Promise<IntakeMatchRecord[]> {
  const admin = createAdminClient();
  const matches: IntakeMatchRecord[] = [];

  const [{ data: accounts }, { data: paymentRequests }, { data: schoolRequests }] =
    await Promise.all([
      admin
        .from("payment_accounts")
        .select(
          "id, organization_name, school_state, status, payment_request_id, owner_id"
        )
        .in("status", ["active", "suspended"]),
      admin
        .from("payment_requests")
        .select(
          "id, organization_name, school_city, school_state, status, admin_email"
        )
        .in("status", ["pending", "approved"]),
      admin
        .from("school_requests")
        .select(
          "id, school_name, school_city, school_state, status, admin_email"
        )
        .in("status", ["pending", "paperwork_sent"]),
    ]);

  const requestById = new Map(
    (paymentRequests ?? []).map((r) => [r.id as string, r])
  );
  const linkedIds: string[] = [];
  for (const account of accounts ?? []) {
    const id = account.payment_request_id as string | null;
    if (id && !requestById.has(id)) linkedIds.push(id);
  }
  if (linkedIds.length > 0) {
    const { data: linked } = await admin
      .from("payment_requests")
      .select(
        "id, organization_name, school_city, school_state, status, admin_email"
      )
      .in("id", linkedIds);
    for (const row of linked ?? []) {
      requestById.set(row.id as string, row);
    }
  }

  const accountIds = (accounts ?? [])
    .map((a) => a.id as string)
    .filter(Boolean);
  const emailsByAccount = new Map<string, string[]>();
  if (accountIds.length > 0) {
    const { data: members } = await admin
      .from("payment_account_members")
      .select("payment_account_id, email")
      .in("payment_account_id", accountIds);
    for (const member of members ?? []) {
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
    const emails = emailsByAccount.get(account.id as string) ?? [null];
    for (const email of emails) {
      matches.push({
        kind: "org_account",
        id: account.id as string,
        name: String(account.organization_name ?? ""),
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
  const result = await sendEmail({
    to: built.to,
    subject: built.subject,
    text: built.text,
    html: built.html,
  });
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
      getSuperAdminIntakeNotifyEmail()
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
      getSuperAdminIntakeNotifyEmail()
    );
    await sendBuiltEmail(built, deps);
  } catch (error) {
    logError("Payment intake SuperAdmin notification failed", error);
  }
}

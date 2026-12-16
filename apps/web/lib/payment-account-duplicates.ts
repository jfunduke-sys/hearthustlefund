import { createAdminClient } from "@/lib/supabase/admin";
import {
  paymentEntitiesLikelyMatch,
  type PaymentEntityMatchInput,
} from "@heart-and-hustle/shared";

export type DuplicatePaymentAccountHit = {
  kind: "account";
  id: string;
  organizationName: string;
  schoolDistrict: string;
  schoolState: string | null;
  programName: string;
  status: string;
  ownerEmail: string | null;
};

export type DuplicatePaymentRequestHit = {
  kind: "request";
  id: string;
  organizationName: string;
  schoolDistrict: string;
  schoolState: string | null;
  status: string;
  adminEmail: string;
  adminName: string;
};

export type PaymentDuplicateMatch = {
  accounts: DuplicatePaymentAccountHit[];
  requests: DuplicatePaymentRequestHit[];
};

function asMatchInput(row: {
  organization_name?: string | null;
  school_district?: string | null;
  school_state?: string | null;
  school_city?: string | null;
}): PaymentEntityMatchInput {
  return {
    organizationName: row.organization_name ?? "",
    schoolDistrict: row.school_district ?? "",
    schoolState: row.school_state ?? null,
    schoolCity: row.school_city ?? null,
  };
}

/**
 * Find active payment accounts and open/approved requests that look like the same school/district.
 */
export async function findPaymentEntityDuplicates(
  candidate: PaymentEntityMatchInput,
  opts?: { excludeRequestId?: string }
): Promise<PaymentDuplicateMatch> {
  const admin = createAdminClient();

  const [{ data: accounts }, { data: requests }] = await Promise.all([
    admin
      .from("payment_accounts")
      .select(
        "id, organization_name, program_name, school_state, status, payment_request_id, owner_id"
      )
      .in("status", ["active", "suspended"]),
    admin
      .from("payment_requests")
      .select(
        "id, organization_name, school_district, school_state, school_city, status, admin_email, admin_name"
      )
      .in("status", ["pending", "approved"]),
  ]);

  const requestById = new Map(
    (requests ?? []).map((r) => [r.id as string, r])
  );

  // Also load request rows linked from accounts (may be older / rejected) for district.
  const linkedIds: string[] = [];
  for (const a of accounts ?? []) {
    const id = a.payment_request_id as string | null;
    if (id && !requestById.has(id)) linkedIds.push(id);
  }
  if (linkedIds.length > 0) {
    const { data: linked } = await admin
      .from("payment_requests")
      .select(
        "id, organization_name, school_district, school_state, school_city, status, admin_email, admin_name"
      )
      .in("id", linkedIds);
    for (const r of linked ?? []) {
      requestById.set(r.id as string, r);
    }
  }

  const ownerIdSet: Record<string, true> = {};
  for (const a of accounts ?? []) {
    const uid = a.owner_id as string | null;
    if (uid) ownerIdSet[uid] = true;
  }
  const ownerIds = Object.keys(ownerIdSet);
  const ownerEmailById: Record<string, string | null> = {};
  await Promise.all(
    ownerIds.map(async (uid) => {
      const { data } = await admin.auth.admin.getUserById(uid);
      ownerEmailById[uid] = data.user?.email ?? null;
    })
  );

  const accountHits: DuplicatePaymentAccountHit[] = [];
  for (const a of accounts ?? []) {
    const linked = a.payment_request_id
      ? requestById.get(a.payment_request_id as string)
      : undefined;
    const entity = asMatchInput({
      organization_name: a.organization_name,
      school_district: linked?.school_district ?? a.organization_name,
      school_state: a.school_state ?? linked?.school_state,
      school_city: linked?.school_city,
    });
    if (!paymentEntitiesLikelyMatch(candidate, entity)) continue;
    accountHits.push({
      kind: "account",
      id: a.id as string,
      organizationName: a.organization_name as string,
      schoolDistrict: (linked?.school_district as string) || "",
      schoolState: (a.school_state as string | null) ?? null,
      programName: a.program_name as string,
      status: a.status as string,
      ownerEmail: ownerEmailById[a.owner_id as string] ?? null,
    });
  }

  const requestHits: DuplicatePaymentRequestHit[] = [];
  for (const r of requests ?? []) {
    if (opts?.excludeRequestId && r.id === opts.excludeRequestId) continue;
    if (
      !paymentEntitiesLikelyMatch(
        candidate,
        asMatchInput({
          organization_name: r.organization_name,
          school_district: r.school_district,
          school_state: r.school_state,
          school_city: r.school_city,
        })
      )
    ) {
      continue;
    }
    requestHits.push({
      kind: "request",
      id: r.id as string,
      organizationName: r.organization_name as string,
      schoolDistrict: r.school_district as string,
      schoolState: (r.school_state as string | null) ?? null,
      status: r.status as string,
      adminEmail: r.admin_email as string,
      adminName: r.admin_name as string,
    });
  }

  return { accounts: accountHits, requests: requestHits };
}

export function hasBlockingPaymentDuplicate(match: PaymentDuplicateMatch) {
  return match.accounts.length > 0 || match.requests.length > 0;
}

export type PaymentEmailConflict = {
  kind: "account" | "request";
  id: string;
  organizationName: string;
  status: string;
  email: string;
};

/**
 * One Main Organizer email may only have one live Organization Account (or open
 * registration). Cancelled / rejected rows do not block.
 */
export async function findPaymentEmailConflicts(
  emailRaw: string,
  opts?: { excludeRequestId?: string }
): Promise<PaymentEmailConflict[]> {
  const email = emailRaw.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return [];

  const admin = createAdminClient();
  const hits: PaymentEmailConflict[] = [];

  const { data: openRequests } = await admin
    .from("payment_requests")
    .select("id, organization_name, status, admin_email")
    .ilike("admin_email", email)
    .in("status", ["pending", "approved"]);

  for (const r of openRequests ?? []) {
    if (opts?.excludeRequestId && r.id === opts.excludeRequestId) continue;
    const rowEmail = String(r.admin_email ?? "")
      .trim()
      .toLowerCase();
    if (rowEmail !== email) continue;
    hits.push({
      kind: "request",
      id: r.id as string,
      organizationName: (r.organization_name as string) || "Organization",
      status: r.status as string,
      email: rowEmail,
    });
  }

  const { data: ownerMembers } = await admin
    .from("payment_account_members")
    .select("payment_account_id, email, role")
    .eq("role", "owner")
    .ilike("email", email);

  const accountIds = Array.from(
    new Set(
      (ownerMembers ?? [])
        .map((m) => m.payment_account_id as string)
        .filter(Boolean)
    )
  );

  if (accountIds.length > 0) {
    const { data: accounts } = await admin
      .from("payment_accounts")
      .select("id, organization_name, status")
      .in("id", accountIds)
      .in("status", ["active", "suspended"]);

    for (const a of accounts ?? []) {
      hits.push({
        kind: "account",
        id: a.id as string,
        organizationName: (a.organization_name as string) || "Organization",
        status: a.status as string,
        email,
      });
    }
  }

  return hits;
}

export function hasBlockingPaymentEmailConflict(
  conflicts: PaymentEmailConflict[]
) {
  return conflicts.length > 0;
}

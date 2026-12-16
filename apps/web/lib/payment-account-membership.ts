import { createAdminClient } from "@/lib/supabase/admin";
import type { PaymentAccountMemberRole } from "@heart-and-hustle/shared";

/** Statuses that still surface in organizer / payment dashboards. */
export const LIVE_PAYMENT_ACCOUNT_STATUSES = ["active", "suspended"] as const;

export type LivePaymentMembership = {
  paymentAccountId: string;
  role: PaymentAccountMemberRole;
  email: string | null;
  organizationName: string;
  programName: string;
  status: string;
  accountCreatedAt: string;
};

/**
 * Memberships whose payment account is still live (not cancelled / deleted).
 * Newest owned account first, then other live memberships by account age.
 */
export async function listLivePaymentMemberships(
  userId: string
): Promise<LivePaymentMembership[]> {
  const admin = createAdminClient();
  const { data: memberships } = await admin
    .from("payment_account_members")
    .select("payment_account_id, role, email")
    .eq("user_id", userId);

  const rows = memberships ?? [];
  if (rows.length === 0) return [];

  const accountIds = Array.from(
    new Set(rows.map((m) => m.payment_account_id as string).filter(Boolean))
  );
  const { data: accounts } = await admin
    .from("payment_accounts")
    .select(
      "id, organization_name, program_name, status, created_at"
    )
    .in("id", accountIds)
    .in("status", [...LIVE_PAYMENT_ACCOUNT_STATUSES]);

  const byId = new Map(
    (accounts ?? []).map((a) => [a.id as string, a] as const)
  );

  const live: LivePaymentMembership[] = [];
  for (const m of rows) {
    const accountId = m.payment_account_id as string;
    const account = byId.get(accountId);
    if (!account) continue;
    live.push({
      paymentAccountId: accountId,
      role: m.role as PaymentAccountMemberRole,
      email: (m.email as string | null) ?? null,
      organizationName: (account.organization_name as string) || "Organization",
      programName: (account.program_name as string) || "Payments",
      status: account.status as string,
      accountCreatedAt: (account.created_at as string) || "",
    });
  }

  live.sort((a, b) => {
    const aOwner = a.role === "owner" ? 0 : 1;
    const bOwner = b.role === "owner" ? 0 : 1;
    if (aOwner !== bOwner) return aOwner - bOwner;
    return b.accountCreatedAt.localeCompare(a.accountCreatedAt);
  });

  return live;
}

export async function getPrimaryLivePaymentMembership(userId: string) {
  const list = await listLivePaymentMemberships(userId);
  return list[0] ?? null;
}

/**
 * Drop memberships on cancelled accounts so a new PP activation cannot land
 * on stale Test School / prior-org dashboards.
 */
export async function detachUserFromCancelledPaymentAccounts(userId: string) {
  const admin = createAdminClient();
  const { data: memberships } = await admin
    .from("payment_account_members")
    .select("id, payment_account_id")
    .eq("user_id", userId);
  if (!memberships?.length) return;

  const accountIds = Array.from(
    new Set(memberships.map((m) => m.payment_account_id as string))
  );
  const { data: cancelled } = await admin
    .from("payment_accounts")
    .select("id")
    .in("id", accountIds)
    .eq("status", "cancelled");
  const cancelledIds = new Set((cancelled ?? []).map((a) => a.id as string));
  if (cancelledIds.size === 0) return;

  const memberIds = memberships
    .filter((m) => cancelledIds.has(m.payment_account_id as string))
    .map((m) => m.id as string);
  if (memberIds.length === 0) return;

  await admin.from("payment_account_members").delete().in("id", memberIds);
}

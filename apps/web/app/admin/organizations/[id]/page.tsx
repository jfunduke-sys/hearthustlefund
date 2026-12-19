import { notFound } from "next/navigation";
import { unstable_noStore as noStore } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { computePaymentCampaignBalance } from "@heart-and-hustle/shared";
import { collectedAmountsByCampaign } from "@/lib/active-program-payments";
import type { PaymentCampaignStatus } from "@heart-and-hustle/shared";
import OrganizationAssistClient from "./organization-assist-client";
import type {
  AdminPaymentAccountRow,
  AdminPaymentCampaignRow,
} from "../../payment-ops-admin";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AdminOrganizationAssistPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  noStore();
  const { id } = await params;
  const admin = createAdminClient();

  const accountRes = await admin
    .from("payment_accounts")
    .select(
      "id, organization_name, program_name, school_state, status, stripe_connect_account_id, stripe_connect_payouts_enabled, created_at, owner_id, organization_logo_url, admin_assist_note"
    )
    .eq("id", id)
    .maybeSingle();

  let account = accountRes.data as Record<string, unknown> | null;
  if (accountRes.error) {
    const fallback = await admin
      .from("payment_accounts")
      .select(
        "id, organization_name, program_name, school_state, status, stripe_connect_account_id, stripe_connect_payouts_enabled, created_at, owner_id, organization_logo_url"
      )
      .eq("id", id)
      .maybeSingle();
    if (fallback.error || !fallback.data) notFound();
    account = fallback.data as Record<string, unknown>;
  } else if (!account) {
    notFound();
  }

  const [{ data: members }, { data: campaigns }] = await Promise.all([
    admin
      .from("payment_account_members")
      .select("id, email, role, user_id, created_at")
      .eq("payment_account_id", id)
      .order("created_at", { ascending: true }),
    admin
      .from("payment_campaigns")
      .select(
        "id, payment_account_id, title, description, status, last_payout_amount, last_payout_at, created_at"
      )
      .eq("payment_account_id", id)
      .order("created_at", { ascending: false }),
  ]);

  const campaignIds = (campaigns ?? []).map((c) => c.id as string);
  let payments:
    | {
        payment_campaign_id: string | null;
        amount: number;
        refunded_at?: string | null;
      }[]
    | null = [];
  let payouts:
    | { payment_campaign_id: string; amount: number; status: string }[]
    | null = [];
  if (campaignIds.length > 0) {
    const paymentsFull = await admin
      .from("program_payments")
      .select("payment_campaign_id, amount, refunded_at")
      .in("payment_campaign_id", campaignIds);
    if (!paymentsFull.error) {
      payments = paymentsFull.data;
    } else {
      const basic = await admin
        .from("program_payments")
        .select("payment_campaign_id, amount")
        .in("payment_campaign_id", campaignIds);
      payments = basic.data;
    }
    const payoutRes = await admin
      .from("payment_campaign_payouts")
      .select("payment_campaign_id, amount, status")
      .in("payment_campaign_id", campaignIds);
    payouts = payoutRes.data;
  }

  const owner = (members ?? []).find((m) => m.role === "owner");
  const accountRow: AdminPaymentAccountRow = {
    id: String(account.id),
    organization_name: String(account.organization_name ?? ""),
    program_name: String(account.program_name ?? ""),
    status: String(account.status ?? ""),
    stripe_connect_account_id:
      (account.stripe_connect_account_id as string | null) ?? null,
    stripe_connect_payouts_enabled: Boolean(
      account.stripe_connect_payouts_enabled
    ),
    created_at: String(account.created_at ?? ""),
    owner_email: owner?.email ?? null,
    member_count: members?.length ?? 0,
  };

  const collectedBy = collectedAmountsByCampaign(payments ?? []);
  const paidOutBy: Record<string, number[]> = {};
  for (const p of payouts ?? []) {
    if (p.status !== "paid" && p.status !== "pending") continue;
    const campaignId = p.payment_campaign_id as string;
    (paidOutBy[campaignId] ??= []).push(Number(p.amount));
  }

  const campaignRows: AdminPaymentCampaignRow[] = (campaigns ?? []).map((c) => {
    const bal = computePaymentCampaignBalance({
      collectedAmounts: collectedBy[c.id] ?? [],
      paidOutAmounts: paidOutBy[c.id] ?? [],
      lastPayoutAmount: c.last_payout_amount,
      lastPayoutAt: c.last_payout_at,
    });
    return {
      id: c.id,
      payment_account_id: c.payment_account_id,
      title: c.title,
      description: c.description,
      status: c.status as PaymentCampaignStatus,
      last_payout_amount: c.last_payout_amount,
      last_payout_at: c.last_payout_at,
      created_at: c.created_at,
      organization_name: accountRow.organization_name,
      program_name: accountRow.program_name,
      account_status: accountRow.status,
      campaignTotal: bal.campaignTotal,
      netBalance: bal.netBalance,
    };
  });

  return (
    <OrganizationAssistClient
      account={accountRow}
      schoolState={(account.school_state as string | null) ?? ""}
      organizationLogoUrl={
        (account.organization_logo_url as string | null) ?? ""
      }
      adminAssistNote={(account.admin_assist_note as string | null) ?? ""}
      members={(members ?? []).map((m) => ({
        id: m.id as string,
        email: (m.email as string | null) ?? null,
        role: m.role as string,
      }))}
      campaigns={campaignRows}
    />
  );
}

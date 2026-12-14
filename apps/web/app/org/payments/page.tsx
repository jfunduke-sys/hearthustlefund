import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { BRAND } from "@/lib/brand";
import {
  computePaymentCampaignBalance,
  type PaymentAccountMemberRole,
  type PaymentCampaignStatus,
} from "@heart-and-hustle/shared";
import OrgPaymentsClient from "./org-payments-client";
import {
  refreshPaymentAccountConnectStatus,
  syncExpiredPaymentCampaigns,
} from "@/app/actions/payment-campaigns";

export default async function OrgPaymentsPage({
  searchParams,
}: {
  searchParams?: { connect?: string };
}) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/coach/login?next=/org/payments");

  const admin = createAdminClient();
  const { data: memberships } = await admin
    .from("payment_account_members")
    .select("payment_account_id, role")
    .eq("user_id", user.id);
  const first = memberships?.[0];
  if (!first) {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold">Payment collection</h1>
        <p className="mt-2 text-slate-600">
          You don&apos;t have a payment account yet. Request one, or accept an
          invite from your organization admin.
        </p>
        <p className="mt-4">
          <Link href="/start" className="text-hh-primary underline">
            Choose a path
          </Link>
        </p>
      </div>
    );
  }

  if (searchParams?.connect === "return" || searchParams?.connect === "refresh") {
    await refreshPaymentAccountConnectStatus(first.payment_account_id).catch(
      () => undefined
    );
  }

  await syncExpiredPaymentCampaigns(first.payment_account_id).catch(
    () => undefined
  );

  const { data: account } = await admin
    .from("payment_accounts")
    .select("*")
    .eq("id", first.payment_account_id)
    .single();
  if (!account) redirect("/organizer");

  const { data: members } = await admin
    .from("payment_account_members")
    .select("email, role")
    .eq("payment_account_id", account.id);

  const { data: campaignRows } = await admin
    .from("payment_campaigns")
    .select(
      "id, title, description, status, start_date, end_date, last_payout_amount, last_payout_at, closed_at, created_at"
    )
    .eq("payment_account_id", account.id)
    .order("created_at", { ascending: false });

  const campaignIds = (campaignRows ?? []).map((c) => c.id);
  const { data: allPayments } =
    campaignIds.length > 0
      ? await admin
          .from("program_payments")
          .select("payment_campaign_id, amount")
          .in("payment_campaign_id", campaignIds)
      : { data: [] };
  const { data: allPayouts } =
    campaignIds.length > 0
      ? await admin
          .from("payment_campaign_payouts")
          .select("payment_campaign_id, amount, status")
          .in("payment_campaign_id", campaignIds)
          .in("status", ["pending", "paid"])
      : { data: [] };

  const collectedBy: Record<string, number[]> = {};
  for (const p of allPayments ?? []) {
    const id = p.payment_campaign_id as string;
    if (!id) continue;
    (collectedBy[id] ??= []).push(Number(p.amount));
  }
  const paidOutBy: Record<string, number[]> = {};
  for (const p of allPayouts ?? []) {
    const id = p.payment_campaign_id as string;
    (paidOutBy[id] ??= []).push(Number(p.amount));
  }

  const campaigns = (campaignRows ?? []).map((c) => {
    const bal = computePaymentCampaignBalance({
      collectedAmounts: collectedBy[c.id] ?? [],
      paidOutAmounts: paidOutBy[c.id] ?? [],
      lastPayoutAmount: c.last_payout_amount,
      lastPayoutAt: c.last_payout_at,
    });
    return {
      id: c.id as string,
      title: c.title as string,
      description: c.description as string | null,
      status: c.status as PaymentCampaignStatus,
      startDate: (c.start_date as string | null) ?? null,
      endDate: (c.end_date as string | null) ?? null,
      campaignTotal: bal.campaignTotal,
      netBalance: bal.netBalance,
      lastPayoutAmount: bal.lastPayoutAmount,
      lastPayoutAt: bal.lastPayoutAt,
      closedAt: c.closed_at as string | null,
    };
  });

  const { data: bills } = await admin
    .from("program_bills")
    .select(
      "id, payment_campaign_id, kind, status, title, payer_name, unique_link_token, created_at"
    )
    .eq("payment_account_id", account.id)
    .order("created_at", { ascending: false });
  const billIds = (bills ?? []).map((b) => b.id);
  const { data: lines } =
    billIds.length > 0
      ? await admin
          .from("program_bill_lines")
          .select("bill_id, quantity, unit_amount")
          .in("bill_id", billIds)
      : { data: [] };
  const { data: billPayments } =
    billIds.length > 0
      ? await admin
          .from("program_payments")
          .select("bill_id, amount")
          .in("bill_id", billIds)
      : { data: [] };

  const dueBy: Record<string, number> = {};
  for (const l of lines ?? []) {
    dueBy[l.bill_id] =
      (dueBy[l.bill_id] ?? 0) + Number(l.quantity) * Number(l.unit_amount);
  }
  const paidBy: Record<string, number> = {};
  for (const p of billPayments ?? []) {
    paidBy[p.bill_id] = (paidBy[p.bill_id] ?? 0) + Number(p.amount);
  }

  const base = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? "";

  return (
    <OrgPaymentsClient
      paymentAccountId={account.id}
      schoolName={account.organization_name}
      teamName={account.program_name}
      appBase={base}
      brand={BRAND.name}
      role={first.role as PaymentAccountMemberRole}
      members={(members ?? []).map((m) => ({
        email: m.email,
        role: m.role as PaymentAccountMemberRole,
      }))}
      campaigns={campaigns}
      bills={(bills ?? []).map((b) => ({
        id: b.id,
        payment_campaign_id: b.payment_campaign_id,
        kind: b.kind,
        status: b.status,
        title: b.title,
        payer_name: b.payer_name,
        unique_link_token: b.unique_link_token,
        due: dueBy[b.id] ?? 0,
        paid: paidBy[b.id] ?? 0,
      }))}
      connect={{
        accountId: account.stripe_connect_account_id ?? null,
        payoutsEnabled: Boolean(account.stripe_connect_payouts_enabled),
        detailsSubmitted: Boolean(account.stripe_connect_details_submitted),
      }}
    />
  );
}

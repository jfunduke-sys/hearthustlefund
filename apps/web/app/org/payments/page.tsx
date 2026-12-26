import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { BRAND } from "@/lib/brand";
import {
  computePaymentCampaignBalance,
  formatProgramBillStatus,
  type PaymentCampaignStatus,
  type ProgramBillKind,
  type ProgramBillStatus,
} from "@heart-and-hustle/shared";
import OrgPaymentsClient from "./org-payments-client";
import {
  refreshPaymentAccountConnectStatus,
  syncExpiredPaymentCampaigns,
} from "@/app/actions/payment-campaigns";
import { getPrimaryLivePaymentMembership } from "@/lib/payment-account-membership";
import { isActiveProgramPayment } from "@/lib/active-program-payments";
import {
  campaignIsArchived,
  campaignNeedsPayout,
} from "@/lib/campaign-archive";

export default async function OrgPaymentsPage({
  searchParams,
}: {
  searchParams?: { connect?: string; c?: string };
}) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/coach/login?next=/org/payments");

  // Legacy deep link ?c= → dedicated campaign page
  if (searchParams?.c) {
    redirect(`/org/payments/c/${encodeURIComponent(searchParams.c)}`);
  }

  const admin = createAdminClient();
  const primary = await getPrimaryLivePaymentMembership(user.id);
  if (!primary) {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold">Payment Campaigns</h1>
        <p className="mt-2 text-slate-600">
          You don&apos;t have a payment account yet. Request one, or accept an
          invite from your organization admin.
        </p>
        <p className="mt-4">
          <Link href="/start" className="text-hh-primary underline">
            Choose a Path
          </Link>
        </p>
      </div>
    );
  }

  if (searchParams?.connect === "return" || searchParams?.connect === "refresh") {
    await refreshPaymentAccountConnectStatus(primary.paymentAccountId).catch(
      () => undefined
    );
  }

  await syncExpiredPaymentCampaigns(primary.paymentAccountId).catch(
    () => undefined
  );

  const { data: account } = await admin
    .from("payment_accounts")
    .select("*")
    .eq("id", primary.paymentAccountId)
    .single();
  if (!account) redirect("/organizer");

  const role = primary.role;

  type CampaignDbRow = {
    id: string;
    title: string;
    description: string | null;
    status: string;
    start_date: string | null;
    end_date: string | null;
    activity_name?: string | null;
    logo_url?: string | null;
    payer_covers_epf?: boolean | null;
    join_code?: string | null;
    kind?: string | null;
    last_payout_amount: number | null;
    last_payout_at: string | null;
    closed_at: string | null;
    created_at: string;
  };
  const fullSelect =
    "id, title, description, status, start_date, end_date, activity_name, logo_url, payer_covers_epf, join_code, kind, last_payout_amount, last_payout_at, closed_at, created_at";
  const midSelect =
    "id, title, description, status, start_date, end_date, logo_url, payer_covers_epf, join_code, last_payout_amount, last_payout_at, closed_at, created_at";
  const baseSelect =
    "id, title, description, status, start_date, end_date, last_payout_amount, last_payout_at, closed_at, created_at";
  let campaignRows: CampaignDbRow[] | null = null;
  {
    const full = await admin
      .from("payment_campaigns")
      .select(fullSelect)
      .eq("payment_account_id", account.id)
      .order("created_at", { ascending: false });
    if (!full.error) {
      campaignRows = (full.data as CampaignDbRow[] | null) ?? null;
    } else if (
      full.error.message.includes("activity_name") ||
      full.error.message.includes("join_code") ||
      full.error.message.includes("logo_url") ||
      full.error.message.includes("payer_covers_epf") ||
      full.error.message.includes("kind")
    ) {
      const mid = await admin
        .from("payment_campaigns")
        .select(midSelect)
        .eq("payment_account_id", account.id)
        .order("created_at", { ascending: false });
      if (!mid.error) {
        campaignRows = (mid.data as CampaignDbRow[] | null) ?? null;
      } else {
        const fallback = await admin
          .from("payment_campaigns")
          .select(baseSelect)
          .eq("payment_account_id", account.id)
          .order("created_at", { ascending: false });
        if (fallback.error) {
          campaignRows = [];
        } else {
          campaignRows = (fallback.data as CampaignDbRow[] | null) ?? null;
        }
      }
    } else {
      // Prefer an empty dashboard over a production RSC digest.
      campaignRows = [];
    }
  }

  // Account Admin sees every campaign. Co-Organizers only see campaigns they were invited to.
  let visibleCampaignRows = (campaignRows ?? []).filter(
    (c) => c.kind !== "event"
  );
  if (role !== "owner") {
    const { data: campMemberships } = await admin
      .from("payment_campaign_members")
      .select("payment_campaign_id")
      .eq("payment_account_id", account.id)
      .eq("user_id", user.id);
    const allowed = new Set(
      (campMemberships ?? []).map((m) => m.payment_campaign_id as string)
    );
    visibleCampaignRows = visibleCampaignRows.filter((c) => allowed.has(c.id));
  }

  const campaignIds = visibleCampaignRows.map((c) => c.id);

  const membersRes =
    campaignIds.length > 0
      ? await admin
          .from("payment_campaign_members")
          .select("payment_campaign_id, email")
          .in("payment_campaign_id", campaignIds)
      : { data: [] as { payment_campaign_id: string; email: string | null }[], error: null };
  const invitesRes =
    campaignIds.length > 0
      ? await admin
          .from("payment_campaign_invites")
          .select("payment_campaign_id, email")
          .in("payment_campaign_id", campaignIds)
          .is("accepted_at", null)
      : { data: [] as { payment_campaign_id: string; email: string }[], error: null };
  // Missing migration tables should not crash the page after a pay-link create.
  const campaignMemberRows = membersRes.error ? [] : membersRes.data ?? [];
  const pendingInviteRows = invitesRes.error ? [] : invitesRes.data ?? [];

  const coOrgsByCampaign: Record<string, { email: string | null }[]> = {};
  for (const m of campaignMemberRows) {
    const id = m.payment_campaign_id as string;
    (coOrgsByCampaign[id] ??= []).push({ email: (m.email as string | null) ?? null });
  }
  const pendingByCampaign: Record<string, { email: string }[]> = {};
  for (const inv of pendingInviteRows) {
    const id = inv.payment_campaign_id as string;
    (pendingByCampaign[id] ??= []).push({ email: inv.email as string });
  }
  type PaymentRow = {
    payment_campaign_id: string | null;
    amount: number;
    payment_campaign_participant_id?: string | null;
    student_name?: string | null;
    refunded_at?: string | null;
  };
  let paymentRows: PaymentRow[] = [];
  if (campaignIds.length > 0) {
    const withPart = await admin
      .from("program_payments")
      .select(
        "payment_campaign_id, amount, payment_campaign_participant_id, student_name, refunded_at"
      )
      .in("payment_campaign_id", campaignIds);
    if (!withPart.error) {
      paymentRows = (withPart.data as PaymentRow[] | null) ?? [];
    } else {
      const basic = await admin
        .from("program_payments")
        .select("payment_campaign_id, amount")
        .in("payment_campaign_id", campaignIds);
      paymentRows = (basic.data as PaymentRow[] | null) ?? [];
    }
  }
  const { data: allPayouts } =
    campaignIds.length > 0
      ? await admin
          .from("payment_campaign_payouts")
          .select("payment_campaign_id, amount, status")
          .in("payment_campaign_id", campaignIds)
          .in("status", ["pending", "paid"])
      : { data: [] };

  const collectedBy: Record<string, number[]> = {};
  for (const p of paymentRows) {
    if (!isActiveProgramPayment(p)) continue;
    const id = p.payment_campaign_id as string;
    if (!id) continue;
    (collectedBy[id] ??= []).push(Number(p.amount));
  }

  const paidOutBy: Record<string, number[]> = {};
  for (const p of allPayouts ?? []) {
    const id = p.payment_campaign_id as string;
    (paidOutBy[id] ??= []).push(Number(p.amount));
  }

  const { data: billRows } = await admin
    .from("program_bills")
    .select(
      "id, payment_campaign_id, payment_campaign_participant_id, kind, status, title, payer_name, unique_link_token, created_at"
    )
    .eq("payment_account_id", account.id)
    .order("created_at", { ascending: false });
  const visibleCampaignIdSet = new Set(campaignIds);
  const latestPayLinkByCampaign: Record<string, string> = {};
  const standaloneBillRows = (billRows ?? []).filter(
    (b) =>
      !b.payment_campaign_id &&
      !(b as { payment_campaign_participant_id?: string | null })
        .payment_campaign_participant_id
  );
  for (const b of billRows ?? []) {
    const campId = b.payment_campaign_id as string | null;
    if (!campId || !visibleCampaignIdSet.has(campId)) continue;
    if (latestPayLinkByCampaign[campId]) continue;
    if (b.status === "cancelled") continue;
    if (b.unique_link_token) {
      latestPayLinkByCampaign[campId] = b.unique_link_token as string;
    }
  }

  const standaloneBillIds = standaloneBillRows.map((b) => b.id as string);
  const { data: standaloneLines } =
    standaloneBillIds.length > 0
      ? await admin
          .from("program_bill_lines")
          .select("bill_id, quantity, unit_amount")
          .in("bill_id", standaloneBillIds)
      : { data: [] };
  const standaloneDueBy: Record<string, number> = {};
  for (const l of standaloneLines ?? []) {
    standaloneDueBy[l.bill_id as string] =
      (standaloneDueBy[l.bill_id as string] ?? 0) +
      Number(l.quantity) * Number(l.unit_amount);
  }
  const { data: standalonePayments } =
    standaloneBillIds.length > 0
      ? await admin
          .from("program_payments")
          .select("bill_id, amount")
          .in("bill_id", standaloneBillIds)
      : { data: [] };
  const standalonePaidBy: Record<string, number> = {};
  for (const p of standalonePayments ?? []) {
    const bid = p.bill_id as string;
    standalonePaidBy[bid] =
      (standalonePaidBy[bid] ?? 0) + Number(p.amount);
  }
  const standaloneBills = standaloneBillRows.map((b) => ({
    id: b.id as string,
    kind: b.kind as ProgramBillKind,
    status: b.status as ProgramBillStatus,
    title: b.title as string,
    payerName: (b.payer_name as string | null) ?? null,
    uniqueLinkToken: b.unique_link_token as string,
    due: standaloneDueBy[b.id as string] ?? 0,
    paid: standalonePaidBy[b.id as string] ?? 0,
    statusLabel: formatProgramBillStatus(b.status as ProgramBillStatus),
  }));

  const participantCountByCampaign: Record<string, number> = {};
  if (campaignIds.length > 0) {
    const partRes = await admin
      .from("payment_campaign_participants")
      .select("payment_campaign_id")
      .in("payment_campaign_id", campaignIds);
    for (const p of partRes.error ? [] : partRes.data ?? []) {
      const id = p.payment_campaign_id as string;
      participantCountByCampaign[id] =
        (participantCountByCampaign[id] ?? 0) + 1;
    }
  }

  const campaigns = visibleCampaignRows.map((c) => {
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
      activityName: (c.activity_name as string | null | undefined) ?? null,
      status: c.status as PaymentCampaignStatus,
      startDate: (c.start_date as string | null) ?? null,
      endDate: (c.end_date as string | null) ?? null,
      campaignTotal: bal.campaignTotal,
      netBalance: bal.netBalance,
      lastPayoutAmount: bal.lastPayoutAmount,
      lastPayoutAt: bal.lastPayoutAt,
      closedAt: c.closed_at as string | null,
      joinCode: (c.join_code as string | null | undefined) ?? null,
      kind: (c.kind === "event" ? "event" : "payment") as "payment" | "event",
      participantCount: participantCountByCampaign[c.id] ?? 0,
      coOrganizers: coOrgsByCampaign[c.id] ?? [],
      pendingInvites: pendingByCampaign[c.id] ?? [],
      latestPayLinkToken: latestPayLinkByCampaign[c.id] ?? null,
      needsPayout: campaignNeedsPayout(c.status, bal.netBalance),
    };
  }).filter((c) => !campaignIsArchived(c.status, c.netBalance));

  const base = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? "";

  return (
    <OrgPaymentsClient
      paymentAccountId={account.id}
      schoolName={account.organization_name}
      teamName={account.program_name}
      appBase={base}
      brand={BRAND.name}
      role={role}
      campaigns={campaigns}
      standaloneBills={standaloneBills}
      connect={{
        accountId: account.stripe_connect_account_id ?? null,
        payoutsEnabled: Boolean(account.stripe_connect_payouts_enabled),
        detailsSubmitted: Boolean(account.stripe_connect_details_submitted),
      }}
    />
  );
}

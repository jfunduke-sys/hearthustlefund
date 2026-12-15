import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { BRAND } from "@/lib/brand";
import {
  computePaymentCampaignBalance,
  type PaymentAccountMemberRole,
  type PaymentCampaignStatus,
  type ProgramBillKind,
  type ProgramBillStatus,
} from "@heart-and-hustle/shared";
import OrgPaymentsClient from "./org-payments-client";
import {
  refreshPaymentAccountConnectStatus,
  syncExpiredPaymentCampaigns,
} from "@/app/actions/payment-campaigns";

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

  const role = first.role as PaymentAccountMemberRole;

  type CampaignDbRow = {
    id: string;
    title: string;
    description: string | null;
    status: string;
    start_date: string | null;
    end_date: string | null;
    logo_url?: string | null;
    payer_covers_epf?: boolean | null;
    join_code?: string | null;
    last_payout_amount: number | null;
    last_payout_at: string | null;
    closed_at: string | null;
    created_at: string;
  };
  const fullSelect =
    "id, title, description, status, start_date, end_date, logo_url, payer_covers_epf, join_code, last_payout_amount, last_payout_at, closed_at, created_at";
  const midSelect =
    "id, title, description, status, start_date, end_date, logo_url, payer_covers_epf, last_payout_amount, last_payout_at, closed_at, created_at";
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
    } else if (full.error.message.includes("join_code")) {
      const mid = await admin
        .from("payment_campaigns")
        .select(midSelect)
        .eq("payment_account_id", account.id)
        .order("created_at", { ascending: false });
      if (!mid.error) {
        campaignRows = (mid.data as CampaignDbRow[] | null) ?? null;
      } else if (
        mid.error.message.includes("logo_url") ||
        mid.error.message.includes("payer_covers_epf")
      ) {
        const fallback = await admin
          .from("payment_campaigns")
          .select(baseSelect)
          .eq("payment_account_id", account.id)
          .order("created_at", { ascending: false });
        if (fallback.error) throw new Error(fallback.error.message);
        campaignRows = (fallback.data as CampaignDbRow[] | null) ?? null;
      } else {
        throw new Error(mid.error.message);
      }
    } else if (
      full.error.message.includes("logo_url") ||
      full.error.message.includes("payer_covers_epf")
    ) {
      const fallback = await admin
        .from("payment_campaigns")
        .select(baseSelect)
        .eq("payment_account_id", account.id)
        .order("created_at", { ascending: false });
      if (fallback.error) throw new Error(fallback.error.message);
      campaignRows = (fallback.data as CampaignDbRow[] | null) ?? null;
    } else {
      throw new Error(full.error.message);
    }
  }

  // Account admin sees every campaign. Co-organizers only see campaigns they were invited to.
  let visibleCampaignRows = campaignRows ?? [];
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
  };
  let paymentRows: PaymentRow[] = [];
  if (campaignIds.length > 0) {
    const withPart = await admin
      .from("program_payments")
      .select(
        "payment_campaign_id, amount, payment_campaign_participant_id, student_name"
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
    const id = p.payment_campaign_id as string;
    if (!id) continue;
    (collectedBy[id] ??= []).push(Number(p.amount));
  }

  type ParticipantRow = {
    id: string;
    payment_campaign_id: string;
    full_name: string;
    program_bill_id: string | null;
    created_at: string;
  };
  let participantRows: ParticipantRow[] = [];
  if (campaignIds.length > 0) {
    const partRes = await admin
      .from("payment_campaign_participants")
      .select("id, payment_campaign_id, full_name, program_bill_id, created_at")
      .in("payment_campaign_id", campaignIds)
      .order("created_at", { ascending: true });
    if (!partRes.error) {
      participantRows = (partRes.data as ParticipantRow[] | null) ?? [];
    }
  }
  const paidByParticipant: Record<string, number> = {};
  for (const p of paymentRows) {
    const pid = p.payment_campaign_participant_id;
    if (!pid) continue;
    paidByParticipant[pid] =
      (paidByParticipant[pid] ?? 0) + Number(p.amount);
  }
  const participantsByCampaign: Record<
    string,
    { id: string; fullName: string; paid: number; billToken: string | null }[]
  > = {};
  const billTokenById: Record<string, string> = {};
  // filled after bills load below
  const paidOutBy: Record<string, number[]> = {};
  for (const p of allPayouts ?? []) {
    const id = p.payment_campaign_id as string;
    (paidOutBy[id] ??= []).push(Number(p.amount));
  }

  type BillDbRow = {
    id: string;
    payment_campaign_id: string | null;
    kind: string;
    status: string;
    title: string;
    payer_name: string | null;
    student_name?: string | null;
    unique_link_token: string;
    created_at: string;
  };
  let billRows: BillDbRow[] = [];
  {
    const withStudent = await admin
      .from("program_bills")
      .select(
        "id, payment_campaign_id, kind, status, title, payer_name, student_name, unique_link_token, created_at"
      )
      .eq("payment_account_id", account.id)
      .order("created_at", { ascending: false });
    if (!withStudent.error) {
      billRows = (withStudent.data as BillDbRow[] | null) ?? [];
    } else {
      const basic = await admin
        .from("program_bills")
        .select(
          "id, payment_campaign_id, kind, status, title, payer_name, unique_link_token, created_at"
        )
        .eq("payment_account_id", account.id)
        .order("created_at", { ascending: false });
      if (basic.error) throw new Error(basic.error.message);
      billRows = (basic.data as BillDbRow[] | null) ?? [];
    }
  }
  const visibleCampaignIdSet = new Set(campaignIds);
  const bills = billRows.filter(
    (b) =>
      role === "owner" ||
      (b.payment_campaign_id &&
        visibleCampaignIdSet.has(b.payment_campaign_id as string))
  );

  for (const b of bills) {
    if (b.unique_link_token) {
      billTokenById[b.id as string] = b.unique_link_token as string;
    }
  }
  for (const p of participantRows) {
    if (!visibleCampaignIdSet.has(p.payment_campaign_id)) continue;
    (participantsByCampaign[p.payment_campaign_id] ??= []).push({
      id: p.id,
      fullName: p.full_name,
      paid: paidByParticipant[p.id] ?? 0,
      billToken: p.program_bill_id
        ? billTokenById[p.program_bill_id] ?? null
        : null,
    });
  }

  const latestPayLinkByCampaign: Record<string, string> = {};
  for (const b of bills) {
    const campId = b.payment_campaign_id as string | null;
    if (!campId || latestPayLinkByCampaign[campId]) continue;
    if (b.status === "cancelled") continue;
    if (b.unique_link_token) {
      latestPayLinkByCampaign[campId] = b.unique_link_token as string;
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
      status: c.status as PaymentCampaignStatus,
      startDate: (c.start_date as string | null) ?? null,
      endDate: (c.end_date as string | null) ?? null,
      campaignTotal: bal.campaignTotal,
      netBalance: bal.netBalance,
      lastPayoutAmount: bal.lastPayoutAmount,
      lastPayoutAt: bal.lastPayoutAt,
      closedAt: c.closed_at as string | null,
      logoUrl: c.logo_url ?? null,
      payerCoversEpf: c.payer_covers_epf !== false,
      joinCode: (c.join_code as string | null | undefined) ?? null,
      coOrganizers: coOrgsByCampaign[c.id] ?? [],
      pendingInvites: pendingByCampaign[c.id] ?? [],
      latestPayLinkToken: latestPayLinkByCampaign[c.id] ?? null,
      participants: participantsByCampaign[c.id] ?? [],
    };
  });
  const billIds = bills.map((b) => b.id);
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
      role={role}
      initialCampaignId={
        searchParams?.c && campaigns.some((c) => c.id === searchParams.c)
          ? searchParams.c
          : null
      }
      campaigns={campaigns}
      bills={bills.map((b) => ({
        id: b.id,
        payment_campaign_id: b.payment_campaign_id,
        kind: b.kind as ProgramBillKind,
        status: b.status as ProgramBillStatus,
        title: b.title,
        payer_name: b.payer_name,
        student_name: b.student_name ?? null,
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

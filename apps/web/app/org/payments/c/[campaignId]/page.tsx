import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { BRAND } from "@/lib/brand";
import {
  canRefundProgramPayment,
  computePaymentCampaignBalance,
  personNameFromParts,
  type PaymentCampaignStatus,
} from "@heart-and-hustle/shared";
import {
  syncExpiredPaymentCampaigns,
} from "@/app/actions/payment-campaigns";
import CampaignDetailClient from "./campaign-detail-client";
import { listLivePaymentMemberships } from "@/lib/payment-account-membership";
import { loadEventPassDashboard } from "@/lib/event-pass-dashboard";

export default async function OrgPaymentCampaignPage({
  params,
}: {
  params: { campaignId: string };
}) {
  const campaignId = params.campaignId;
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect(`/coach/login?next=/org/payments/c/${encodeURIComponent(campaignId)}`);
  }

  const admin = createAdminClient();
  const liveMemberships = await listLivePaymentMemberships(user.id);
  if (liveMemberships.length === 0) {
    return (
      <div className="min-h-screen bg-slate-50 px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold">Payment Collection</h1>
        <p className="mt-2 text-slate-600">
          You don&apos;t have a payment account yet.
        </p>
        <p className="mt-4">
          <Link href="/organizer" className="text-hh-primary underline">
            Back to Organizer Dashboard
          </Link>
        </p>
      </div>
    );
  }

  type CampaignDbRow = {
    id: string;
    title: string;
    description: string | null;
    status: string;
    start_date: string | null;
    end_date: string | null;
    activity_name?: string | null;
    amount_due?: number | null;
    logo_url?: string | null;
    payer_covers_epf?: boolean | null;
    join_code?: string | null;
    kind?: string | null;
    max_tickets?: number | null;
    light_show_join_code?: string | null;
    light_show_enabled?: boolean | null;
    event_date?: string | null;
    event_start_time?: string | null;
    event_finish_time?: string | null;
    last_payout_amount: number | null;
    last_payout_at: string | null;
    closed_at: string | null;
    payment_account_id: string;
  };

  const fullSelect =
    "id, title, description, activity_name, amount_due, status, start_date, end_date, logo_url, payer_covers_epf, join_code, kind, max_tickets, light_show_join_code, light_show_enabled, event_date, event_start_time, event_finish_time, last_payout_amount, last_payout_at, closed_at, payment_account_id";
  const midSelect =
    "id, title, description, status, start_date, end_date, logo_url, payer_covers_epf, join_code, last_payout_amount, last_payout_at, closed_at, payment_account_id";
  const baseSelect =
    "id, title, description, status, start_date, end_date, last_payout_amount, last_payout_at, closed_at, payment_account_id";

  let campaign: CampaignDbRow | null = null;
  {
    const full = await admin
      .from("payment_campaigns")
      .select(fullSelect)
      .eq("id", campaignId)
      .maybeSingle();
    if (!full.error) {
      campaign = (full.data as CampaignDbRow | null) ?? null;
    } else if (
      full.error.message.includes("activity_name") ||
      full.error.message.includes("amount_due") ||
      full.error.message.includes("join_code") ||
      full.error.message.includes("logo_url") ||
      full.error.message.includes("payer_covers_epf") ||
      full.error.message.includes("kind") ||
      full.error.message.includes("max_tickets") ||
      full.error.message.includes("light_show") ||
      full.error.message.includes("event_date") ||
      full.error.message.includes("event_start_time") ||
      full.error.message.includes("event_finish_time")
    ) {
      const mid = await admin
        .from("payment_campaigns")
        .select(midSelect)
        .eq("id", campaignId)
        .maybeSingle();
      if (!mid.error) {
        campaign = (mid.data as CampaignDbRow | null) ?? null;
      } else {
        const basic = await admin
          .from("payment_campaigns")
          .select(baseSelect)
          .eq("id", campaignId)
          .maybeSingle();
        if (basic.error) throw new Error(basic.error.message);
        campaign = (basic.data as CampaignDbRow | null) ?? null;
      }
    } else {
      throw new Error(full.error.message);
    }
  }
  if (!campaign) notFound();

  const paymentAccountId = campaign.payment_account_id as string;
  const membership = liveMemberships.find(
    (m) => m.paymentAccountId === paymentAccountId
  );
  if (!membership) notFound();

  const role = membership.role;

  await syncExpiredPaymentCampaigns(paymentAccountId).catch(() => undefined);

  const { data: account } = await admin
    .from("payment_accounts")
    .select("*")
    .eq("id", paymentAccountId)
    .single();
  if (!account) redirect("/organizer");

  if (role !== "owner") {
    const { data: campMem } = await admin
      .from("payment_campaign_members")
      .select("id")
      .eq("payment_campaign_id", campaignId)
      .eq("payment_account_id", paymentAccountId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!campMem) notFound();
  }

  const [
    membersRes,
    invitesRes,
    paymentsRes,
    payoutsRes,
    billsRes,
    partsRes,
    accountOwnersRes,
    checkedInRes,
  ] = await Promise.all([
      admin
        .from("payment_campaign_members")
        .select("user_id, email, first_name, last_name")
        .eq("payment_campaign_id", campaignId),
      admin
        .from("payment_campaign_invites")
        .select("email")
        .eq("payment_campaign_id", campaignId)
        .is("accepted_at", null),
      admin
        .from("program_payments")
        .select(
          "id, bill_id, amount, total_charged_amount, student_name, student_first_name, student_last_name, payer_name, payer_first_name, payer_last_name, payer_email, checkout_payment_method, payment_campaign_participant_id, created_at, refunded_at"
        )
        .eq("payment_campaign_id", campaignId)
        .order("created_at", { ascending: false }),
      admin
        .from("payment_campaign_payouts")
        .select("amount, status")
        .eq("payment_campaign_id", campaignId)
        .in("status", ["pending", "paid"]),
      admin
        .from("program_bills")
        .select(
          "id, kind, status, title, payer_name, payer_first_name, payer_last_name, student_name, student_first_name, student_last_name, unique_link_token, payment_campaign_participant_id, created_at"
        )
        .eq("payment_campaign_id", campaignId)
        .order("created_at", { ascending: false }),
      admin
        .from("payment_campaign_participants")
        .select(
          "id, full_name, first_name, last_name, email, phone, program_bill_id, created_at, complimentary"
        )
        .eq("payment_campaign_id", campaignId)
        .order("created_at", { ascending: true }),
      admin
        .from("payment_account_members")
        .select("user_id, email, role, first_name, last_name, title")
        .eq("payment_account_id", paymentAccountId)
        .eq("role", "owner"),
      admin
        .from("event_tickets")
        .select(
          "id, holder_name, admit_code, status, checked_in_at, checked_in_station, payment_campaign_participant_id, program_payment_id, issued_at"
        )
        .eq("payment_campaign_id", campaignId)
        .neq("status", "void")
        .order("issued_at", { ascending: true }),
    ]);

  async function resolvePersonName(
    userId: string | null | undefined,
    email: string | null | undefined
  ): Promise<{ name: string | null; email: string | null; title: string | null }> {
    const fallbackEmail = email?.trim().toLowerCase() || null;
    if (!userId) {
      return {
        name: nameFromEmail(fallbackEmail),
        email: fallbackEmail,
        title: null,
      };
    }
    try {
      const { data } = await admin.auth.admin.getUserById(userId);
      const user = data.user;
      const meta = user?.user_metadata as
        | {
            full_name?: string;
            name?: string;
            title?: string;
            first_name?: string;
            last_name?: string;
          }
        | null
        | undefined;
      const fromMeta =
        (typeof meta?.full_name === "string" && meta.full_name.trim()) ||
        (typeof meta?.name === "string" && meta.name.trim()) ||
        [meta?.first_name, meta?.last_name]
          .map((s) => (typeof s === "string" ? s.trim() : ""))
          .filter(Boolean)
          .join(" ") ||
        null;
      const titleFromMeta =
        typeof meta?.title === "string" && meta.title.trim()
          ? meta.title.trim()
          : null;
      const resolvedEmail =
        (user?.email?.trim().toLowerCase() || null) ?? fallbackEmail;
      return {
        name: fromMeta || nameFromEmail(resolvedEmail),
        email: resolvedEmail,
        title: titleFromMeta,
      };
    } catch {
      return {
        name: nameFromEmail(fallbackEmail),
        email: fallbackEmail,
        title: null,
      };
    }
  }

  function nameFromEmail(email: string | null): string | null {
    if (!email) return null;
    const local = email.split("@")[0] ?? "";
    const cleaned = local
      .replace(/[._+-]+/g, " ")
      .trim()
      .replace(/\b\w/g, (c) => c.toUpperCase());
    return cleaned || null;
  }

  type PaymentDb = {
    id: string;
    bill_id: string;
    amount: number;
    total_charged_amount?: number | null;
    student_name?: string | null;
    student_first_name?: string | null;
    student_last_name?: string | null;
    payer_name?: string | null;
    payer_first_name?: string | null;
    payer_last_name?: string | null;
    payer_email?: string | null;
    checkout_payment_method?: string | null;
    payment_campaign_participant_id?: string | null;
    created_at?: string | null;
    refunded_at?: string | null;
  };
  type BillDb = {
    id: string;
    kind: string;
    status: string;
    title: string;
    payer_name: string | null;
    payer_first_name?: string | null;
    payer_last_name?: string | null;
    student_name?: string | null;
    student_first_name?: string | null;
    student_last_name?: string | null;
    unique_link_token: string;
    payment_campaign_participant_id?: string | null;
    created_at: string;
  };

  // Fallbacks when participant/student/refund columns are missing.
  let paymentRows: PaymentDb[] = !paymentsRes.error
    ? ((paymentsRes.data as PaymentDb[] | null) ?? [])
    : [];
  if (paymentsRes.error) {
    const msg = paymentsRes.error.message;
    const selectWithoutRefund = msg.includes("refunded_at")
      ? "id, bill_id, amount, total_charged_amount, student_name, payer_name, payer_email, checkout_payment_method, payment_campaign_participant_id, created_at"
      : msg.includes("total_charged_amount")
        ? "id, bill_id, amount, student_name, payer_name, payer_email, checkout_payment_method, payment_campaign_participant_id, created_at, refunded_at"
        : msg.includes("first_name") || msg.includes("last_name")
          ? "id, bill_id, amount, total_charged_amount, student_name, payer_name, payer_email, checkout_payment_method, payment_campaign_participant_id, created_at, refunded_at"
          : "id, bill_id, amount, payer_name, payer_email, created_at";
    const basic = await admin
      .from("program_payments")
      .select(selectWithoutRefund)
      .eq("payment_campaign_id", campaignId)
      .order("created_at", { ascending: false });
    paymentRows = (basic.data as PaymentDb[] | null) ?? [];
  }

  let billRows: BillDb[] = !billsRes.error
    ? ((billsRes.data as BillDb[] | null) ?? [])
    : [];
  if (billsRes.error) {
    const basic = await admin
      .from("program_bills")
      .select(
        billsRes.error.message.includes("first_name") ||
          billsRes.error.message.includes("last_name")
          ? "id, kind, status, title, payer_name, student_name, unique_link_token, payment_campaign_participant_id, created_at"
          : "id, kind, status, title, payer_name, unique_link_token, created_at"
      )
      .eq("payment_campaign_id", campaignId)
      .order("created_at", { ascending: false });
    billRows = (basic.data as BillDb[] | null) ?? [];
  }

  type ParticipantDb = {
    id: string;
    full_name: string;
    first_name?: string | null;
    last_name?: string | null;
    email?: string | null;
    phone?: string | null;
    program_bill_id: string | null;
    created_at: string;
    complimentary?: boolean | null;
  };
  let participantRows: ParticipantDb[] = [];
  if (!partsRes.error) {
    participantRows = (partsRes.data as ParticipantDb[] | null) ?? [];
  } else if (
    partsRes.error.message.includes("email") ||
    partsRes.error.message.includes("phone") ||
    partsRes.error.message.includes("complimentary") ||
    partsRes.error.message.includes("first_name") ||
    partsRes.error.message.includes("last_name")
  ) {
    const basic = await admin
      .from("payment_campaign_participants")
      .select("id, full_name, email, phone, program_bill_id, created_at")
      .eq("payment_campaign_id", campaignId)
      .order("created_at", { ascending: true });
    participantRows = (basic.data as ParticipantDb[] | null) ?? [];
  }
  const pendingInvites = (invitesRes.error ? [] : invitesRes.data ?? []).map(
    (i) => ({ email: i.email as string })
  );

  type OwnerMemberRow = {
    user_id: string;
    email: string | null;
    first_name?: string | null;
    last_name?: string | null;
    title?: string | null;
  };
  let ownerRows: OwnerMemberRow[] = accountOwnersRes.error
    ? []
    : ((accountOwnersRes.data as OwnerMemberRow[] | null) ?? []);
  if (
    accountOwnersRes.error &&
    (accountOwnersRes.error.message.includes("first_name") ||
      accountOwnersRes.error.message.includes("last_name") ||
      accountOwnersRes.error.message.includes("title"))
  ) {
    const basic = await admin
      .from("payment_account_members")
      .select("user_id, email, role")
      .eq("payment_account_id", paymentAccountId)
      .eq("role", "owner");
    ownerRows = (basic.data as OwnerMemberRow[] | null) ?? [];
  }

  let requestProfile: {
    firstName: string | null;
    lastName: string | null;
    title: string | null;
  } | null = null;
  const paymentRequestId =
    (account as { payment_request_id?: string | null }).payment_request_id ??
    null;
  if (paymentRequestId) {
    const { data: req } = await admin
      .from("payment_requests")
      .select("admin_first_name, admin_last_name, signer_title")
      .eq("id", paymentRequestId)
      .maybeSingle();
    if (req) {
      requestProfile = {
        firstName: String(req.admin_first_name ?? "").trim() || null,
        lastName: String(req.admin_last_name ?? "").trim() || null,
        title: String(req.signer_title ?? "").trim() || null,
      };
    }
  }

  const ownerRow = ownerRows[0];
  const accountAdmin = ownerRow
    ? await resolvePersonName(
        ownerRow.user_id as string,
        (ownerRow.email as string | null) ?? null
      ).then((p) => {
        const storedName = [ownerRow.first_name, ownerRow.last_name]
          .map((s) => String(s ?? "").trim())
          .filter(Boolean)
          .join(" ");
        const requestName = requestProfile
          ? [requestProfile.firstName, requestProfile.lastName]
              .filter(Boolean)
              .join(" ")
          : "";
        const title =
          String(ownerRow.title ?? "").trim() ||
          requestProfile?.title ||
          p.title ||
          null;
        return {
          name: storedName || requestName || p.name,
          email: p.email,
          title,
          role: "Account Admin" as const,
        };
      })
    : null;

  let coOrganizerRows: Array<{
    user_id: string;
    email: string | null;
    first_name?: string | null;
    last_name?: string | null;
  }> = membersRes.error
    ? []
    : ((membersRes.data as Array<{
        user_id: string;
        email: string | null;
        first_name?: string | null;
        last_name?: string | null;
      }> | null) ?? []);
  if (membersRes.error) {
    const basic = await admin
      .from("payment_campaign_members")
      .select("user_id, email")
      .eq("payment_campaign_id", campaignId);
    coOrganizerRows =
      (basic.data as Array<{
        user_id: string;
        email: string | null;
      }> | null) ?? [];
  }
  const coOrganizers = await Promise.all(
    coOrganizerRows.map(async (m) => {
      const storedName = [m.first_name, m.last_name]
        .map((s) => String(s ?? "").trim())
        .filter(Boolean)
        .join(" ");
      const person = await resolvePersonName(
        m.user_id as string,
        (m.email as string | null) ?? null
      );
      return {
        name: storedName || person.name,
        email: person.email,
        role: "Co-Organizer" as const,
      };
    })
  );

  const billById: Record<
    string,
    {
      title: string;
      token: string;
      student_name: string | null;
      student_first_name: string | null;
      student_last_name: string | null;
      payer_name: string | null;
      payer_first_name: string | null;
      payer_last_name: string | null;
      participantId: string | null;
      status: string | null;
    }
  > = {};
  const billTokenByParticipantId: Record<string, string> = {};
  for (const b of billRows) {
    const pid =
      (b.payment_campaign_participant_id as string | null | undefined) ?? null;
    billById[b.id as string] = {
      title: b.title as string,
      token: b.unique_link_token as string,
      student_name: (b.student_name as string | null | undefined) ?? null,
      student_first_name: (b.student_first_name as string | null | undefined) ?? null,
      student_last_name: (b.student_last_name as string | null | undefined) ?? null,
      payer_name: (b.payer_name as string | null) ?? null,
      payer_first_name: (b.payer_first_name as string | null | undefined) ?? null,
      payer_last_name: (b.payer_last_name as string | null | undefined) ?? null,
      participantId: pid,
      status: (b.status as string | null | undefined) ?? null,
    };
    if (pid && b.unique_link_token) {
      billTokenByParticipantId[pid] = b.unique_link_token as string;
    }
  }

  const participantById: Record<
    string,
    {
      fullName: string;
      firstName: string;
      lastName: string;
      billToken: string | null;
      claimed: boolean;
    }
  > = {};
  for (const p of participantRows) {
    const id = p.id as string;
    const billId = p.program_bill_id as string | null;
    const tokenFromBillId = billId ? billById[billId]?.token ?? null : null;
    const billToken =
      tokenFromBillId || billTokenByParticipantId[id] || null;
    const billStatus =
      (billId ? billById[billId]?.status : null) ||
      billRows.find((b) => b.payment_campaign_participant_id === id)?.status ||
      null;
    const participantName = personNameFromParts({
      firstName: p.first_name,
      lastName: p.last_name,
      fullName: p.full_name as string,
    });
    participantById[id] = {
      fullName: participantName.fullName || (p.full_name as string),
      firstName: participantName.firstName,
      lastName: participantName.lastName,
      billToken,
      claimed: billStatus === "paid",
    };
  }

  const paidByParticipant: Record<string, number> = {};
  const receiptEmailByParticipant: Record<string, string> = {};
  for (const p of paymentRows) {
    if (p.refunded_at) continue;
    const pid = p.payment_campaign_participant_id as string | null | undefined;
    if (!pid) continue;
    const receiptEmail = (p as { payer_email?: string | null }).payer_email?.trim();
    if (campaign.kind === "event" && receiptEmail && !receiptEmailByParticipant[pid]) {
      receiptEmailByParticipant[pid] = receiptEmail;
    }
    paidByParticipant[pid] =
      (paidByParticipant[pid] ?? 0) + Number(p.amount);
  }

  const passData = campaign.kind === "event" ? await loadEventPassDashboard(campaignId) : null;
  const passById = new Map((passData?.dashboard.passes ?? []).map((p) => [p.ticketId, p]));

  const participants = participantRows.map((p) => {
    const id = p.id as string;
    const name = personNameFromParts({
      firstName: p.first_name,
      lastName: p.last_name,
      fullName: p.full_name as string,
    });
    return {
      id,
      fullName: name.fullName || (p.full_name as string),
      firstName: name.firstName,
      lastName: name.lastName,
      email: receiptEmailByParticipant[id] ?? (p.email as string | null | undefined) ?? null,
      phone: (p.phone as string | null | undefined) ?? null,
      paid: paidByParticipant[id] ?? 0,
      claimed: participantById[id]?.claimed ?? false,
      complimentary: !passData?.studentParticipantIds.has(id) && (
        Boolean(p.complimentary) ||
        (campaign.kind === "event" &&
          Number(campaign.amount_due) > 0 &&
          (participantById[id]?.claimed ?? false) &&
          (paidByParticipant[id] ?? 0) === 0)),
      billToken: participantById[id]?.billToken ?? null,
      createdAt: (p.created_at as string | null | undefined) ?? null,
    };
  });

  const activePaymentAmounts = paymentRows
    .filter((p) => !p.refunded_at)
    .map((p) => Number(p.amount));

  const bal = computePaymentCampaignBalance({
    collectedAmounts: activePaymentAmounts,
    paidOutAmounts: (payoutsRes.data ?? []).map((p) => Number(p.amount)),
    lastPayoutAmount: campaign.last_payout_amount,
    lastPayoutAt: campaign.last_payout_at,
  });

  const payments = paymentRows.map((p) => {
    const bill = billById[p.bill_id as string];
    const pid = p.payment_campaign_participant_id as string | null | undefined;
    const studentFromPayment =
      (p.student_name as string | null | undefined)?.trim() || null;
    const studentFallback =
      (pid && participantById[pid]?.fullName) ||
      bill?.student_name?.trim() ||
      null;
    const studentName = studentFromPayment || studentFallback || "—";
    const studentParts = personNameFromParts({
      firstName:
        p.student_first_name ||
        (pid ? participantById[pid]?.firstName : null) ||
        bill?.student_first_name,
      lastName:
        p.student_last_name ||
        (pid ? participantById[pid]?.lastName : null) ||
        bill?.student_last_name,
      fullName: studentName === "—" ? "" : studentName,
    });
    const payerFromPayment =
      (p.payer_name as string | null | undefined)?.trim() || null;
    const payerFallback = bill?.payer_name?.trim() || null;
    const payerName = payerFromPayment || payerFallback || "—";
    const payerParts = personNameFromParts({
      firstName: p.payer_first_name || bill?.payer_first_name,
      lastName: p.payer_last_name || bill?.payer_last_name,
      fullName: payerName === "—" ? "" : payerName,
    });
    const refundedAt = p.refunded_at ?? null;
    const amount = Number(p.amount);
    const totalChargedRaw = p.total_charged_amount;
    const totalCharged =
      totalChargedRaw != null && Number.isFinite(Number(totalChargedRaw))
        ? Number(totalChargedRaw)
        : null;
    return {
      id: p.id as string,
      amount,
      totalCharged,
      studentName,
      studentFirstName: studentParts.firstName,
      studentLastName: studentParts.lastName,
      payerName,
      payerFirstName: payerParts.firstName,
      payerLastName: payerParts.lastName,
      payerEmail: (p.payer_email as string | null | undefined) ?? null,
      method: (p.checkout_payment_method as string | null | undefined) ?? null,
      createdAt: (p.created_at as string) ?? null,
      billToken: bill?.token ?? null,
      billTitle: bill?.title ?? null,
      participantId: pid ?? null,
      refundedAt,
      canRefund: canRefundProgramPayment({
        amount,
        netBalance: bal.netBalance,
        alreadyRefunded: Boolean(refundedAt),
      }),
    };
  });

  const base = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? "";

  return (
    <CampaignDetailClient
      paymentAccountId={paymentAccountId}
      schoolName={account.organization_name as string}
      teamName={account.program_name as string}
      appBase={base}
      brand={BRAND.name}
      role={role}
      connect={{
        accountId: account.stripe_connect_account_id ?? null,
        payoutsEnabled: Boolean(account.stripe_connect_payouts_enabled),
        detailsSubmitted: Boolean(account.stripe_connect_details_submitted),
      }}
      campaign={{
        id: campaign.id,
        title: campaign.title,
        description: campaign.description,
        activityName: (campaign.activity_name as string | null | undefined) ?? null,
        status: campaign.status as PaymentCampaignStatus,
        startDate: campaign.start_date,
        endDate: campaign.end_date,
        campaignTotal: bal.campaignTotal,
        netBalance: bal.netBalance,
        lastPayoutAmount: bal.lastPayoutAmount,
        lastPayoutAt: bal.lastPayoutAt,
        closedAt: campaign.closed_at,
        logoUrl: campaign.logo_url ?? null,
        payerCoversEpf: campaign.payer_covers_epf !== false,
        amountDue:
          campaign.amount_due != null && Number.isFinite(Number(campaign.amount_due))
            ? Number(campaign.amount_due)
            : null,
        joinCode: (campaign.join_code as string | null | undefined) ?? null,
        kind: campaign.kind === "event" ? "event" : "payment",
        requireVerifiedEmail:
          campaign.kind === "event"
            ? (((await admin.from("payment_campaigns").select("require_verified_email").eq("id", campaign.id).maybeSingle()).data
                ?.require_verified_email as boolean | null | undefined) ?? null)
            : null,
        maxTickets:
          campaign.max_tickets != null && Number.isFinite(Number(campaign.max_tickets))
            ? Number(campaign.max_tickets)
            : null,
        lightShowJoinCode:
          (campaign.light_show_join_code as string | null | undefined) ?? null,
        lightShowEnabled: campaign.light_show_enabled === true,
        eventDate: (campaign.event_date as string | null | undefined) ?? null,
        eventStartTime:
          (campaign.event_start_time as string | null | undefined) ?? null,
        eventFinishTime:
          (campaign.event_finish_time as string | null | undefined) ?? null,
        accountAdmin,
        coOrganizers,
        pendingInvites,
        participants,
        eventTickets: orderDoublePasses(checkedInRes.error ? [] : checkedInRes.data ?? [], passById).map(
          (row) => {
            const participantId =
              (row.payment_campaign_participant_id as string | null) ?? null;
            const participant = participants.find((p) => p.id === participantId);
            const paymentId =
              (row.program_payment_id as string | null | undefined) ?? null;
            const student = passById.get(row.id as string)?.kind === "student";
            const payment = student ? null :
              payments.find((p) => p.id === paymentId) ??
              payments.find(
                (p) => participantId && p.participantId === participantId
              ) ??
              null;
            const complimentary = Boolean(participant?.complimentary);
            const freeEventTicket =
              campaign.kind === "event" && Number(campaign.amount_due) === 0;
            return {
              id: row.id as string,
              holderName: (row.holder_name as string) || "Guest",
              email: participant?.email ?? null,
              admitCode: row.admit_code as string,
              status: (row.status as string) || "issued",
              checkedInAt: (row.checked_in_at as string | null) ?? null,
              ticketType: complimentary
                ? ("comp" as const)
                : freeEventTicket || student
                  ? ("free" as const)
                  : ("purchased" as const),
              participantId,
              paymentId: payment?.id ?? paymentId,
              canRefund: Boolean(payment?.canRefund),
              refunded: Boolean(payment?.refundedAt),
            };
          }
        ),
        checkedInTickets: (checkedInRes.error ? [] : checkedInRes.data ?? [])
          .filter((row) => row.status === "checked_in")
          .sort((a, b) => {
            const aAt = String(a.checked_in_at ?? "");
            const bAt = String(b.checked_in_at ?? "");
            return bAt.localeCompare(aAt);
          })
          .map((row) => ({
            id: row.id as string,
            holderName: (row.holder_name as string) || "Guest",
            admitCode: row.admit_code as string,
            checkedInAt: (row.checked_in_at as string | null) ?? null,
            station: (row.checked_in_station as string | null) ?? null,
          })),
      }}
      payments={payments}
      passDashboard={passData?.dashboard ?? null}
    />
  );
}

/** Keeps each guest pass directly after the ticket holder on the same purchase. */
function orderDoublePasses<T extends { id: unknown }>(
  rows: T[],
  passById: Map<string, { orderId: string | null; kind: string }>
): T[] {
  if (!passById.size) return rows;
  const guests = new Map<string, T>();
  for (const row of rows) {
    const pass = passById.get(row.id as string);
    if (pass?.kind === "double_guest" && pass.orderId) guests.set(pass.orderId, row);
  }
  const out: T[] = [];
  for (const row of rows) {
    const pass = passById.get(row.id as string);
    if (pass?.kind === "double_guest") continue;
    out.push(row);
    const guest = pass?.orderId ? guests.get(pass.orderId) : undefined;
    if (guest) {
      out.push(guest);
      guests.delete(pass!.orderId!);
    }
  }
  return out.concat(Array.from(guests.values()));
}

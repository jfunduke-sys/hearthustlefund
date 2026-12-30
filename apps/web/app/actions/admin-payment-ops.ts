"use server";

import { revalidatePath } from "next/cache";
import Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { campaignMoneyKey, stripeRefusedTransfer, TRANSFER_UNCONFIRMED, withMoneyLock } from "@/lib/money-lock";
import { assertSuperAdmin } from "@/app/actions/admin";
import { MIN_DONATION_DOLLARS } from "@/lib/brand";
import { allocatePaymentCampaignJoinCode } from "@/lib/payment-campaign-join-code";
import {
  collectedAmountsExcludingRefunds,
  paymentLinkStatusLabel,
  programPaymentStatusLabel,
} from "@/lib/active-program-payments";
import { markProgramPaymentRefunded } from "@/lib/mark-program-payment-refunded";
import { isStripePaymentIntentId } from "@/lib/stripe-donation-fee";
import {
  canRefundProgramPayment,
  computePaymentCampaignBalance,
  computePayoutOptions,
  isPayoutMethod,
  type PayoutMethod,
} from "@heart-and-hustle/shared";

function revalidateAdminPayments() {
  revalidatePath("/admin");
  revalidatePath("/admin/payments");
  revalidatePath("/admin/organizations");
  revalidatePath("/org/payments");
  revalidatePath("/organizer");
}

export async function adminClosePaymentCampaign(campaignId: string) {
  const user = await assertSuperAdmin();
  const admin = createAdminClient();
  const { error } = await admin
    .from("payment_campaigns")
    .update({
      status: "closed",
      closed_at: new Date().toISOString(),
      closed_by: user.id,
    })
    .eq("id", campaignId)
    .eq("status", "open");
  if (error) throw new Error(error.message);
  revalidateAdminPayments();
}

export async function adminReopenPaymentCampaign(campaignId: string) {
  await assertSuperAdmin();
  const admin = createAdminClient();
  const { error } = await admin
    .from("payment_campaigns")
    .update({
      status: "open",
      closed_at: null,
      closed_by: null,
    })
    .eq("id", campaignId)
    .eq("status", "closed");
  if (error) throw new Error(error.message);
  revalidateAdminPayments();
}

export async function adminSetPaymentAccountStatus(
  paymentAccountId: string,
  status: "active" | "suspended" | "cancelled"
) {
  await assertSuperAdmin();
  const admin = createAdminClient();
  const { error } = await admin
    .from("payment_accounts")
    .update({ status })
    .eq("id", paymentAccountId);
  if (error) throw new Error(error.message);
  // Closing an org frees the email for a new registration; drop memberships so
  // Returning Organizer / PP activation cannot reopen the closed dashboard.
  if (status === "cancelled") {
    await admin
      .from("payment_account_members")
      .delete()
      .eq("payment_account_id", paymentAccountId);
  }
  revalidateAdminPayments();
}

export async function adminCancelProgramBill(billId: string) {
  await assertSuperAdmin();
  const admin = createAdminClient();
  const { error } = await admin
    .from("program_bills")
    .update({ status: "cancelled", cancelled_at: new Date().toISOString() })
    .eq("id", billId)
    .in("status", ["draft", "open", "viewed", "overdue", "partially_paid"]);
  if (error) throw new Error(error.message);
  revalidateAdminPayments();
}

export async function adminRefreshPaymentAccountConnect(
  paymentAccountId: string
) {
  await assertSuperAdmin();
  const sk = process.env.STRIPE_SECRET_KEY;
  if (!sk) throw new Error("Stripe is not configured.");
  const admin = createAdminClient();
  const { data: account } = await admin
    .from("payment_accounts")
    .select("stripe_connect_account_id")
    .eq("id", paymentAccountId)
    .maybeSingle();
  if (!account?.stripe_connect_account_id) {
    throw new Error("This account has not connected Stripe yet.");
  }
  const stripe = new Stripe(sk);
  const conn = await stripe.accounts.retrieve(account.stripe_connect_account_id);
  await admin
    .from("payment_accounts")
    .update({
      stripe_connect_details_submitted: Boolean(conn.details_submitted),
      stripe_connect_charges_enabled: Boolean(conn.charges_enabled),
      stripe_connect_payouts_enabled: Boolean(conn.payouts_enabled),
    })
    .eq("id", paymentAccountId);
  revalidateAdminPayments();
  return { payoutsEnabled: Boolean(conn.payouts_enabled) };
}

/** SuperAdmin payout — same check / Connect options as org admin. */
export async function adminRequestCampaignPayout(
  campaignId: string,
  method: PayoutMethod = "connect"
) {
  await assertSuperAdmin();
  return withMoneyLock(campaignMoneyKey(String(campaignId)), () => adminRequestCampaignPayoutLocked(campaignId, method));
}

async function adminRequestCampaignPayoutLocked(
  campaignId: string,
  method: PayoutMethod = "connect"
) {
  const user = await assertSuperAdmin();
  if (!isPayoutMethod(method)) throw new Error("Choose check or bank transfer.");

  const admin = createAdminClient();
  const { data: campaign } = await admin
    .from("payment_campaigns")
    .select("id, title, payment_account_id, status")
    .eq("id", campaignId)
    .maybeSingle();
  if (!campaign) throw new Error("Campaign not found.");

  const { data: account } = await admin
    .from("payment_accounts")
    .select(
      "id, organization_name, stripe_connect_account_id, stripe_connect_payouts_enabled, status"
    )
    .eq("id", campaign.payment_account_id)
    .maybeSingle();
  if (!account || account.status === "cancelled") {
    throw new Error("Payment account is not available.");
  }

  const paymentsFull = await admin
    .from("program_payments")
    .select("amount, refunded_at")
    .eq("payment_campaign_id", campaignId);
  let collectedAmounts: number[] = [];
  if (paymentsFull.error?.message.includes("refunded_at")) {
    const basic = await admin
      .from("program_payments")
      .select("amount")
      .eq("payment_campaign_id", campaignId);
    collectedAmounts = (basic.data ?? []).map((p) => Number(p.amount));
  } else {
    if (paymentsFull.error) throw new Error(paymentsFull.error.message);
    collectedAmounts = (paymentsFull.data ?? [])
      .filter((p) => !p.refunded_at)
      .map((p) => Number(p.amount));
  }
  const { data: payouts, error: payoutsErr } = await admin
    .from("payment_campaign_payouts")
    .select("amount")
    .eq("payment_campaign_id", campaignId)
    .in("status", ["pending", "paid"]);
  if (payoutsErr) throw new Error(payoutsErr.message);
  const balance = computePaymentCampaignBalance({
    collectedAmounts,
    paidOutAmounts: (payouts ?? []).map((p) => Number(p.amount)),
  });
  if (balance.netBalance < MIN_DONATION_DOLLARS) {
    throw new Error(
      `Nothing to payout (net must be at least $${MIN_DONATION_DOLLARS}).`
    );
  }

  const quote = computePayoutOptions(balance.netBalance);
  const option = method === "check" ? quote.check : quote.connect;
  const now = new Date().toISOString();

  if (method === "check") {
    const { error } = await admin.from("payment_campaign_payouts").insert({
      payment_campaign_id: campaignId,
      payment_account_id: account.id,
      method: "check",
      amount: option.grossAmount,
      fee_amount: 0,
      net_amount: option.netAmount,
      status: "pending",
      requested_by: user.id,
    });
    if (error) throw new Error(error.message);
    await admin
      .from("payment_campaigns")
      .update({
        last_payout_amount: option.netAmount,
        last_payout_at: now,
      })
      .eq("id", campaignId);
    revalidateAdminPayments();
    return {
      method: "check" as const,
      amount: option.grossAmount,
      netAmount: option.netAmount,
      feeAmount: 0,
    };
  }

  const sk = process.env.STRIPE_SECRET_KEY;
  if (!sk) throw new Error("Stripe is not configured.");
  if (!account.stripe_connect_account_id) {
    throw new Error("Organization has not connected Stripe.");
  }
  if (!account.stripe_connect_payouts_enabled) {
    throw new Error("Stripe Connect onboarding is incomplete for this org.");
  }
  if (option.netAmount < MIN_DONATION_DOLLARS) {
    throw new Error("Net after transfer fee is too small to send.");
  }

  const stripe = new Stripe(sk);
  const { data: payoutRow, error: insErr } = await admin
    .from("payment_campaign_payouts")
    .insert({
      payment_campaign_id: campaignId,
      payment_account_id: account.id,
      method: "connect",
      amount: option.grossAmount,
      fee_amount: option.feeAmount,
      net_amount: option.netAmount,
      status: "pending",
      requested_by: user.id,
    })
    .select("id")
    .single();
  if (insErr || !payoutRow) {
    throw new Error(insErr?.message ?? "Could not create payout record.");
  }

  try {
    const transfer = await stripe.transfers.create({
      amount: Math.round(option.netAmount * 100),
      currency: "usd",
      destination: account.stripe_connect_account_id,
      description: `H&H admin payout: ${campaign.title}`,
      metadata: {
        hh_product: "program_payment",
        payment_account_id: account.id,
        payment_campaign_id: campaignId,
        payment_campaign_payout_id: payoutRow.id,
        initiated_by: "superadmin",
        payout_method: "connect",
        fee_amount: String(option.feeAmount),
      },
    }, { idempotencyKey: `payout-${payoutRow.id}` });
    await admin
      .from("payment_campaign_payouts")
      .update({
        status: "paid",
        stripe_transfer_id: transfer.id,
        paid_at: now,
      })
      .eq("id", payoutRow.id);
    await admin
      .from("payment_campaigns")
      .update({
        last_payout_amount: option.netAmount,
        last_payout_at: now,
      })
      .eq("id", campaignId);
    revalidateAdminPayments();
    return {
      method: "connect" as const,
      amount: option.grossAmount,
      netAmount: option.netAmount,
      feeAmount: option.feeAmount,
      transferId: transfer.id,
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Stripe transfer failed.";
    if (!stripeRefusedTransfer(e)) {
      console.error("[payout unconfirmed]", payoutRow.id, message);
      await admin.from("payment_campaign_payouts").update({ failure_message: message }).eq("id", payoutRow.id);
      throw new Error(TRANSFER_UNCONFIRMED);
    }
    await admin
      .from("payment_campaign_payouts")
      .update({ status: "failed", failure_message: message })
      .eq("id", payoutRow.id);
    throw new Error(message);
  }
}

/** Mark a pending check payout as mailed / paid. */
export async function adminMarkPaymentCampaignCheckPaid(
  payoutId: string,
  note?: string
) {
  await assertSuperAdmin();
  const admin = createAdminClient();
  const { data: row } = await admin
    .from("payment_campaign_payouts")
    .select("id, method, status")
    .eq("id", payoutId)
    .maybeSingle();
  if (!row) throw new Error("Payout not found.");
  if (row.method !== "check") {
    throw new Error("Only check payouts are marked paid manually.");
  }
  if (row.status !== "pending") {
    throw new Error("This payout is not pending.");
  }
  const { error } = await admin
    .from("payment_campaign_payouts")
    .update({
      status: "paid",
      paid_at: new Date().toISOString(),
      admin_note: note?.trim() || null,
    })
    .eq("id", payoutId);
  if (error) throw new Error(error.message);
  revalidateAdminPayments();
}

export async function adminCreatePaymentCampaign(input: {
  paymentAccountId: string;
  title: string;
  description?: string | null;
  amountDue: number;
  activityName?: string | null;
  kind?: "payment" | "event" | null;
  freeEvent?: boolean;
  eventDate?: string | null;
  eventStartTime?: string | null;
  eventFinishTime?: string | null;
  maxTickets?: number | null;
}) {
  const user = await assertSuperAdmin();
  const title = input.title.trim();
  if (title.length < 1) throw new Error("Enter a campaign name.");
  const kind = input.kind === "event" ? "event" : "payment";
  const freeEvent = kind === "event" && input.freeEvent === true;
  const amountDue = freeEvent ? 0 : Number(input.amountDue);
  if (!freeEvent && (!Number.isFinite(amountDue) || amountDue < MIN_DONATION_DOLLARS)) {
    throw new Error(
      `Enter the amount due per participant (at least $${MIN_DONATION_DOLLARS}).`
    );
  }
  const eventDate =
    kind === "event" ? String(input.eventDate ?? "").trim().slice(0, 10) : null;
  if (kind === "event" && !/^\d{4}-\d{2}-\d{2}$/.test(eventDate ?? "")) {
    throw new Error("Enter the event date.");
  }

  const admin = createAdminClient();
  const { data: account } = await admin
    .from("payment_accounts")
    .select("id, status")
    .eq("id", input.paymentAccountId)
    .maybeSingle();
  if (!account) throw new Error("Organization account not found.");
  if (account.status !== "active") {
    throw new Error("Campaigns can only be created on an active organization.");
  }

  let joinCode: string | null = null;
  try {
    joinCode = await allocatePaymentCampaignJoinCode(admin);
  } catch {
    joinCode = null;
  }
  let lightShowJoinCode: string | null = null;
  if (kind === "event") {
    try {
      const { allocateLightShowJoinCode } = await import("@/lib/event-tickets");
      lightShowJoinCode = await allocateLightShowJoinCode(admin);
    } catch {
      lightShowJoinCode = null;
    }
  }

  const insert: Record<string, unknown> = {
    payment_account_id: input.paymentAccountId,
    title,
    description: input.description?.trim() || null,
    amount_due: Math.round(amountDue * 100) / 100,
    payer_covers_epf: true,
    status: "open",
    created_by: user.id,
    kind,
  };
  if (input.activityName?.trim()) insert.activity_name = input.activityName.trim();
  if (kind === "event") {
    insert.event_date = eventDate;
    if (input.eventStartTime?.trim()) {
      insert.event_start_time = input.eventStartTime.trim();
    }
    if (input.eventFinishTime?.trim()) {
      insert.event_finish_time = input.eventFinishTime.trim();
    }
    if (
      input.maxTickets != null &&
      Number.isFinite(Number(input.maxTickets)) &&
      Number(input.maxTickets) > 0
    ) {
      insert.max_tickets = Math.round(Number(input.maxTickets));
    }
    if (lightShowJoinCode) {
      insert.light_show_join_code = lightShowJoinCode;
      insert.light_show_enabled = false;
    }
  }
  if (joinCode) insert.join_code = joinCode;

  const first = await admin
    .from("payment_campaigns")
    .insert(insert)
    .select("id")
    .single();
  if (first.error) {
    const errMsg = first.error.message ?? "";
    if (errMsg.includes("join_code") || errMsg.includes("amount_due")) {
      const retryInsert = { ...insert };
      if (errMsg.includes("join_code")) delete retryInsert.join_code;
      if (errMsg.includes("amount_due")) delete retryInsert.amount_due;
      const retry = await admin
        .from("payment_campaigns")
        .insert(retryInsert)
        .select("id")
        .single();
      if (retry.error || !retry.data) {
        throw new Error(retry.error?.message ?? "Could not create campaign.");
      }
      revalidateAdminPayments();
      revalidatePath(`/admin/organizations/${input.paymentAccountId}`);
      return { id: retry.data.id as string };
    }
    throw new Error(first.error.message);
  }
  if (!first.data) throw new Error("Could not create campaign.");
  revalidateAdminPayments();
  revalidatePath(`/admin/organizations/${input.paymentAccountId}`);
  return { id: first.data.id as string };
}

export async function adminUpdatePaymentCampaign(input: {
  paymentAccountId: string;
  campaignId: string;
  title: string;
  description?: string | null;
  amountDue?: number | null;
  adminAssistNote?: string | null;
}) {
  await assertSuperAdmin();
  const title = input.title.trim();
  if (title.length < 1) throw new Error("Enter a campaign name.");

  const patch: Record<string, unknown> = {
    title,
    description: input.description?.trim() || null,
  };
  if (input.amountDue !== undefined && input.amountDue !== null) {
    const amountDue = Number(input.amountDue);
    if (!Number.isFinite(amountDue) || amountDue < MIN_DONATION_DOLLARS) {
      throw new Error(
        `Amount due per participant must be at least $${MIN_DONATION_DOLLARS}.`
      );
    }
    patch.amount_due = Math.round(amountDue * 100) / 100;
  }
  if (input.adminAssistNote !== undefined) {
    patch.admin_assist_note = input.adminAssistNote?.trim() || null;
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("payment_campaigns")
    .update(patch)
    .eq("id", input.campaignId)
    .eq("payment_account_id", input.paymentAccountId);
  if (error) {
    if (error.message.includes("admin_assist_note")) {
      delete patch.admin_assist_note;
      const retry = await admin
        .from("payment_campaigns")
        .update(patch)
        .eq("id", input.campaignId)
        .eq("payment_account_id", input.paymentAccountId);
      if (retry.error) throw new Error(retry.error.message);
    } else {
      throw new Error(error.message);
    }
  }
  revalidateAdminPayments();
}

export async function adminUpdatePaymentAccount(input: {
  paymentAccountId: string;
  organizationName: string;
  programName: string;
  schoolState?: string | null;
  organizationLogoUrl?: string | null;
  adminAssistNote?: string | null;
}) {
  await assertSuperAdmin();
  const organizationName = input.organizationName.trim();
  const programName = input.programName.trim();
  if (organizationName.length < 1) throw new Error("Enter an organization name.");
  if (programName.length < 1) throw new Error("Enter a program name.");

  let logoUrl: string | null | undefined = undefined;
  if (input.organizationLogoUrl !== undefined) {
    const raw = input.organizationLogoUrl?.trim() || "";
    if (raw) {
      if (raw.length > 2048) throw new Error("Logo URL is too long.");
      if (!/^https:\/\//i.test(raw)) {
        throw new Error("Logo must be an https URL.");
      }
      logoUrl = raw;
    } else {
      logoUrl = null;
    }
  }

  const patch: Record<string, unknown> = {
    organization_name: organizationName,
    program_name: programName,
    school_state: input.schoolState?.trim() || null,
  };
  if (logoUrl !== undefined) patch.organization_logo_url = logoUrl;
  if (input.adminAssistNote !== undefined) {
    patch.admin_assist_note = input.adminAssistNote?.trim() || null;
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("payment_accounts")
    .update(patch)
    .eq("id", input.paymentAccountId);
  if (error) {
    const errMsg = error.message ?? "";
    if (
      errMsg.includes("admin_assist_note") ||
      errMsg.includes("organization_logo_url")
    ) {
      if (errMsg.includes("admin_assist_note")) delete patch.admin_assist_note;
      if (errMsg.includes("organization_logo_url")) {
        delete patch.organization_logo_url;
      }
      const retry = await admin
        .from("payment_accounts")
        .update(patch)
        .eq("id", input.paymentAccountId);
      if (retry.error) throw new Error(retry.error.message);
    } else {
      throw new Error(error.message);
    }
  }
  revalidateAdminPayments();
  revalidatePath(`/admin/organizations/${input.paymentAccountId}`);
}

type AdminBillRow = {
  id: string;
  title: string;
  kind: string;
  status: string;
  payer_name: string | null;
  payer_email: string | null;
  unique_link_token: string;
  created_at: string;
  student_name?: string | null;
  payment_campaign_participant_id?: string | null;
};

type AdminPaymentRow = {
  id: string;
  bill_id: string | null;
  amount: number;
  stated_amount?: number | null;
  total_charged_amount?: number | null;
  payer_name: string | null;
  payer_email: string | null;
  created_at: string;
  stripe_payment_id: string | null;
  student_name?: string | null;
  refunded_at?: string | null;
  payment_campaign_participant_id?: string | null;
  checkout_payment_method?: string | null;
  stripe_refund_id?: string | null;
};

export async function adminGetCampaignDetail(campaignId: string) {
  await assertSuperAdmin();
  const admin = createAdminClient();
  const { data: campaign } = await admin
    .from("payment_campaigns")
    .select("*")
    .eq("id", campaignId)
    .maybeSingle();
  if (!campaign) throw new Error("Campaign not found.");

  const billsFull = await admin
    .from("program_bills")
    .select(
      "id, title, kind, status, payer_name, payer_email, unique_link_token, created_at, student_name, payment_campaign_participant_id"
    )
    .eq("payment_campaign_id", campaignId)
    .order("created_at", { ascending: false });
  const bills: AdminBillRow[] = !billsFull.error
    ? ((billsFull.data as AdminBillRow[] | null) ?? [])
    : (((
        await admin
          .from("program_bills")
          .select(
            "id, title, kind, status, payer_name, payer_email, unique_link_token, created_at"
          )
          .eq("payment_campaign_id", campaignId)
          .order("created_at", { ascending: false })
      ).data as AdminBillRow[] | null) ?? []);

  const paymentsFull = await admin
    .from("program_payments")
    .select(
      "id, bill_id, amount, stated_amount, total_charged_amount, payer_name, payer_email, created_at, stripe_payment_id, student_name, refunded_at, payment_campaign_participant_id, checkout_payment_method, stripe_refund_id"
    )
    .eq("payment_campaign_id", campaignId)
    .order("created_at", { ascending: false });
  let payments: AdminPaymentRow[] = [];
  if (!paymentsFull.error) {
    payments = (paymentsFull.data as AdminPaymentRow[] | null) ?? [];
  } else {
    const basic = await admin
      .from("program_payments")
      .select(
        "id, bill_id, amount, stated_amount, total_charged_amount, payer_name, payer_email, created_at, stripe_payment_id"
      )
      .eq("payment_campaign_id", campaignId)
      .order("created_at", { ascending: false });
    payments = (basic.data as AdminPaymentRow[] | null) ?? [];
  }

  const [{ data: payouts }, { data: account }, participantsRes] =
    await Promise.all([
      admin
        .from("payment_campaign_payouts")
        .select(
          "id, method, amount, fee_amount, net_amount, status, stripe_transfer_id, failure_message, admin_note, paid_at, created_at"
        )
        .eq("payment_campaign_id", campaignId)
        .order("created_at", { ascending: false }),
      admin
        .from("payment_accounts")
        .select(
          "id, organization_name, program_name, status, stripe_connect_payouts_enabled"
        )
        .eq("id", campaign.payment_account_id)
        .maybeSingle(),
      admin
        .from("payment_campaign_participants")
        .select("id, full_name, email, program_bill_id")
        .eq("payment_campaign_id", campaignId),
    ]);

  const participants = participantsRes.error ? [] : participantsRes.data ?? [];
  const participantNameById: Record<string, string> = {};
  const participantNameByBillId: Record<string, string> = {};
  for (const p of participants) {
    participantNameById[p.id as string] = String(p.full_name ?? "");
    if (p.program_bill_id) {
      participantNameByBillId[p.program_bill_id as string] = String(
        p.full_name ?? ""
      );
    }
  }

  const billIds = bills.map((b) => b.id);
  const { data: lines } =
    billIds.length > 0
      ? await admin
          .from("program_bill_lines")
          .select("bill_id, quantity, unit_amount")
          .in("bill_id", billIds)
      : { data: [] };
  const dueBy: Record<string, number> = {};
  for (const l of lines ?? []) {
    dueBy[l.bill_id] =
      (dueBy[l.bill_id] ?? 0) + Number(l.quantity) * Number(l.unit_amount);
  }
  const paidByBill: Record<string, number> = {};
  for (const p of payments) {
    if (!p.bill_id || p.refunded_at) continue;
    paidByBill[p.bill_id] = (paidByBill[p.bill_id] ?? 0) + Number(p.amount);
  }

  const refundedTotal = payments
    .filter((p) => p.refunded_at)
    .reduce((sum, p) => sum + Number(p.amount), 0);
  const balance = computePaymentCampaignBalance({
    collectedAmounts: collectedAmountsExcludingRefunds(payments),
    paidOutAmounts: (payouts ?? [])
      .filter((p) => p.status === "paid" || p.status === "pending")
      .map((p) => Number(p.amount)),
    lastPayoutAmount: campaign.last_payout_amount,
    lastPayoutAt: campaign.last_payout_at,
  });

  const billById = new Map(bills.map((b) => [b.id, b]));

  return {
    campaign,
    account,
    balance,
    refundedTotal,
    bills: bills.map((b) => {
      const participantName =
        (b.payment_campaign_participant_id
          ? participantNameById[b.payment_campaign_participant_id]
          : "") ||
        participantNameByBillId[b.id] ||
        b.student_name?.trim() ||
        "";
      return {
        ...b,
        due: dueBy[b.id] ?? 0,
        paid: paidByBill[b.id] ?? 0,
        participantName: participantName || "—",
        statusLabel: paymentLinkStatusLabel(b.status),
      };
    }),
    payments: payments.map((p) => {
      const bill = p.bill_id ? billById.get(p.bill_id) : undefined;
      const participantName =
        p.student_name?.trim() ||
        (p.payment_campaign_participant_id
          ? participantNameById[p.payment_campaign_participant_id]
          : "") ||
        bill?.student_name?.trim() ||
        (bill?.payment_campaign_participant_id
          ? participantNameById[bill.payment_campaign_participant_id]
          : "") ||
        "—";
      const refundedAt = p.refunded_at ?? null;
      return {
        ...p,
        participantName,
        payerName: p.payer_name?.trim() || bill?.payer_name?.trim() || "—",
        statusLabel: programPaymentStatusLabel(refundedAt),
        canRefund: canRefundProgramPayment({
          amount: Number(p.amount),
          netBalance: balance.netBalance,
          alreadyRefunded: Boolean(refundedAt),
        }),
      };
    }),
    payouts: payouts ?? [],
  };
}

export async function adminGetProgramPaymentStripeRecord(paymentId: string) {
  await assertSuperAdmin();
  const admin = createAdminClient();
  const { data: payment } = await admin
    .from("program_payments")
    .select(
      "id, amount, total_charged_amount, stripe_payment_id, refunded_at, stripe_refund_id, payer_email, payer_name"
    )
    .eq("id", paymentId)
    .maybeSingle();
  if (!payment) throw new Error("Payment not found.");

  const stripePaymentId = String(payment.stripe_payment_id || "");
  const sk = process.env.STRIPE_SECRET_KEY;
  if (!sk) {
    return {
      configured: false,
      paymentIntentId: stripePaymentId || null,
      status: null,
      amount: Number(payment.total_charged_amount ?? payment.amount),
      amountReceived: null,
      currency: "usd",
      receiptEmail: payment.payer_email ?? null,
      chargeId: null,
      refunds: [] as { id: string; amount: number; status: string | null }[],
      dashboardUrl: stripePaymentId
        ? `https://dashboard.stripe.com/payments/${encodeURIComponent(stripePaymentId)}`
        : "https://dashboard.stripe.com",
      failureMessage: "Stripe is not configured.",
    };
  }
  if (!isStripePaymentIntentId(stripePaymentId)) {
    throw new Error("This payment has no Stripe PaymentIntent.");
  }

  const stripe = new Stripe(sk);
  const pi = await stripe.paymentIntents.retrieve(stripePaymentId, {
    expand: ["latest_charge"],
  });
  const charge =
    pi.latest_charge && typeof pi.latest_charge !== "string"
      ? pi.latest_charge
      : null;
  const refunds = await stripe.refunds.list({
    payment_intent: stripePaymentId,
    limit: 10,
  });

  return {
    configured: true,
    paymentIntentId: pi.id,
    status: pi.status,
    amount: pi.amount / 100,
    amountReceived: pi.amount_received / 100,
    currency: pi.currency,
    receiptEmail: pi.receipt_email ?? payment.payer_email ?? null,
    chargeId: charge?.id ?? (typeof pi.latest_charge === "string" ? pi.latest_charge : null),
    refunds: refunds.data.map((r) => ({
      id: r.id,
      amount: r.amount / 100,
      status: r.status,
    })),
    dashboardUrl: `https://dashboard.stripe.com/payments/${encodeURIComponent(pi.id)}`,
    failureMessage: pi.last_payment_error?.message ?? null,
  };
}

export async function adminRefundProgramPayment(paymentId: string) {
  await assertSuperAdmin();
  const { data: target, error } = await createAdminClient()
    .from("program_payments")
    .select("payment_campaign_id")
    .eq("id", paymentId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!target) throw new Error("Payment not found.");
  return withMoneyLock(campaignMoneyKey(String(target.payment_campaign_id ?? paymentId)), () => adminRefundProgramPaymentLocked(paymentId));
}

async function adminRefundProgramPaymentLocked(paymentId: string) {
  const user = await assertSuperAdmin();
  const admin = createAdminClient();
  const paymentFull = await admin
    .from("program_payments")
    .select(
      "id, amount, stripe_payment_id, payment_campaign_id, payment_account_id, refunded_at"
    )
    .eq("id", paymentId)
    .maybeSingle();
  let payment = paymentFull.data as {
    id: string;
    amount: number;
    stripe_payment_id: string;
    payment_campaign_id: string | null;
    payment_account_id: string | null;
    refunded_at?: string | null;
  } | null;
  if (paymentFull.error?.message.includes("refunded_at")) {
    const basic = await admin
      .from("program_payments")
      .select(
        "id, amount, stripe_payment_id, payment_campaign_id, payment_account_id"
      )
      .eq("id", paymentId)
      .maybeSingle();
    if (basic.error) throw new Error(basic.error.message);
    payment = basic.data as typeof payment;
  } else if (paymentFull.error) {
    throw new Error(paymentFull.error.message);
  }
  if (!payment) throw new Error("Payment not found.");
  if (!payment.payment_campaign_id) {
    throw new Error("This payment is not attached to a payment campaign.");
  }
  if (payment.refunded_at) {
    throw new Error("This payment was already refunded.");
  }

  const detail = await adminGetCampaignDetail(payment.payment_campaign_id);
  if (
    !canRefundProgramPayment({
      amount: Number(payment.amount),
      netBalance: detail.balance.netBalance,
      alreadyRefunded: false,
    })
  ) {
    throw new Error(
      "This payment is already included in a payout (or reserved by a pending payout). Refund it outside Heart & Hustle, or contact support."
    );
  }

  const sk = process.env.STRIPE_SECRET_KEY;
  if (!sk) throw new Error("Stripe is not configured.");
  const stripePaymentId = String(payment.stripe_payment_id || "");
  if (!isStripePaymentIntentId(stripePaymentId)) {
    throw new Error("This payment has no refundable Stripe PaymentIntent.");
  }

  const stripe = new Stripe(sk);
  let refund: Stripe.Refund;
  try {
    refund = await stripe.refunds.create({
      payment_intent: stripePaymentId,
      reason: "requested_by_customer",
      metadata: {
        hh_product: "program_payment",
        payment_account_id: payment.payment_account_id ?? "",
        payment_campaign_id: payment.payment_campaign_id,
        program_payment_id: payment.id,
        refunded_by: user.id,
        initiated_by: "superadmin",
      },
    }, { idempotencyKey: `refund-${payment.id}-${user.id}` });
  } catch (e: unknown) {
    const msg =
      e instanceof Error ? e.message : "Stripe could not refund this payment.";
    throw new Error(msg);
  }

  const marked = await markProgramPaymentRefunded({
    paymentId: payment.id,
    stripeRefundId: refund.id,
    refundedBy: user.id,
  });
  if (!marked.ok) throw new Error(marked.error);

  revalidateAdminPayments();
  revalidatePath(`/admin/payments/${payment.payment_campaign_id}`);
  revalidatePath(`/org/payments/c/${payment.payment_campaign_id}`);
  return {
    refundId: refund.id,
    amount: Number(payment.amount),
  };
}

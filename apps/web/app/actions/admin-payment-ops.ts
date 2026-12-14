"use server";

import { revalidatePath } from "next/cache";
import Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSuperAdmin } from "@/app/actions/admin";
import { MIN_DONATION_DOLLARS } from "@/lib/brand";
import { computePaymentCampaignBalance } from "@heart-and-hustle/shared";

function revalidateAdminPayments() {
  revalidatePath("/admin");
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

/** SuperAdmin payout of a campaign’s current net (same Transfer path as org admin). */
export async function adminRequestCampaignPayout(campaignId: string) {
  const user = await assertSuperAdmin();
  const sk = process.env.STRIPE_SECRET_KEY;
  if (!sk) throw new Error("Stripe is not configured.");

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
  if (!account.stripe_connect_account_id) {
    throw new Error("Organization has not connected Stripe.");
  }
  if (!account.stripe_connect_payouts_enabled) {
    throw new Error("Stripe Connect onboarding is incomplete for this org.");
  }

  const { data: payments } = await admin
    .from("program_payments")
    .select("amount")
    .eq("payment_campaign_id", campaignId);
  const { data: payouts } = await admin
    .from("payment_campaign_payouts")
    .select("amount")
    .eq("payment_campaign_id", campaignId)
    .eq("status", "paid");
  const balance = computePaymentCampaignBalance({
    collectedAmounts: (payments ?? []).map((p) => Number(p.amount)),
    paidOutAmounts: (payouts ?? []).map((p) => Number(p.amount)),
  });
  if (balance.netBalance < MIN_DONATION_DOLLARS) {
    throw new Error(
      `Nothing to payout (net must be at least $${MIN_DONATION_DOLLARS}).`
    );
  }

  const amountCents = Math.round(balance.netBalance * 100);
  const stripe = new Stripe(sk);
  const { data: payoutRow, error: insErr } = await admin
    .from("payment_campaign_payouts")
    .insert({
      payment_campaign_id: campaignId,
      payment_account_id: account.id,
      amount: balance.netBalance,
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
      amount: amountCents,
      currency: "usd",
      destination: account.stripe_connect_account_id,
      description: `H&H admin payout: ${campaign.title}`,
      metadata: {
        hh_product: "program_payment",
        payment_account_id: account.id,
        payment_campaign_id: campaignId,
        payment_campaign_payout_id: payoutRow.id,
        initiated_by: "superadmin",
      },
    });
    const now = new Date().toISOString();
    await admin
      .from("payment_campaign_payouts")
      .update({ status: "paid", stripe_transfer_id: transfer.id })
      .eq("id", payoutRow.id);
    await admin
      .from("payment_campaigns")
      .update({
        last_payout_amount: balance.netBalance,
        last_payout_at: now,
      })
      .eq("id", campaignId);
    revalidateAdminPayments();
    return { amount: balance.netBalance, transferId: transfer.id };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Stripe transfer failed.";
    await admin
      .from("payment_campaign_payouts")
      .update({ status: "failed", failure_message: message })
      .eq("id", payoutRow.id);
    throw new Error(message);
  }
}

export async function adminGetCampaignDetail(campaignId: string) {
  await assertSuperAdmin();
  const admin = createAdminClient();
  const { data: campaign } = await admin
    .from("payment_campaigns")
    .select("*")
    .eq("id", campaignId)
    .maybeSingle();
  if (!campaign) throw new Error("Campaign not found.");

  const [{ data: bills }, { data: payments }, { data: payouts }, { data: account }] =
    await Promise.all([
      admin
        .from("program_bills")
        .select(
          "id, title, kind, status, payer_name, payer_email, unique_link_token, created_at"
        )
        .eq("payment_campaign_id", campaignId)
        .order("created_at", { ascending: false }),
      admin
        .from("program_payments")
        .select(
          "id, bill_id, amount, stated_amount, total_charged_amount, payer_name, payer_email, created_at, stripe_payment_id"
        )
        .eq("payment_campaign_id", campaignId)
        .order("created_at", { ascending: false }),
      admin
        .from("payment_campaign_payouts")
        .select(
          "id, amount, status, stripe_transfer_id, failure_message, created_at"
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
    ]);

  const billIds = (bills ?? []).map((b) => b.id);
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
  for (const p of payments ?? []) {
    if (!p.bill_id) continue;
    paidByBill[p.bill_id] = (paidByBill[p.bill_id] ?? 0) + Number(p.amount);
  }

  const balance = computePaymentCampaignBalance({
    collectedAmounts: (payments ?? []).map((p) => Number(p.amount)),
    paidOutAmounts: (payouts ?? [])
      .filter((p) => p.status === "paid")
      .map((p) => Number(p.amount)),
    lastPayoutAmount: campaign.last_payout_amount,
    lastPayoutAt: campaign.last_payout_at,
  });

  return {
    campaign,
    account,
    balance,
    bills: (bills ?? []).map((b) => ({
      ...b,
      due: dueBy[b.id] ?? 0,
      paid: paidByBill[b.id] ?? 0,
    })),
    payments: payments ?? [],
    payouts: payouts ?? [],
  };
}

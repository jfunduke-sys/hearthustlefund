"use server";

import { revalidatePath } from "next/cache";
import Stripe from "stripe";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { MIN_DONATION_DOLLARS } from "@/lib/brand";
import {
  computePaymentCampaignBalance,
  computePayoutOptions,
  isPayoutMethod,
  paymentCampaignShouldAutoClose,
  type PayoutMethod,
} from "@heart-and-hustle/shared";
import { getPaymentMembership } from "@/app/actions/payment-accounts";
import { buildPaymentCampaignCoOrganizerInviteEmail } from "@/lib/organizer-launch-emails";
import { sendTransactionalEmail } from "@/lib/send-transactional-email";
import {
  allocatePaymentCampaignJoinCode,
  ensurePaymentCampaignJoinCode,
} from "@/lib/payment-campaign-join-code";

function appBaseUrl() {
  return (
    process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, "") ||
    "https://www.hearthustlefund.com"
  );
}

async function sendCampaignCoOrganizerInviteEmail(input: {
  token: string;
  inviteeEmail: string;
  campaignTitle: string;
  organizationName: string;
  programName?: string | null;
  invitedByEmail?: string | null;
}) {
  const invitePath = `/org/join/${encodeURIComponent(input.token)}`;
  const inviteUrl = `${appBaseUrl()}${invitePath}`;
  const mail = buildPaymentCampaignCoOrganizerInviteEmail({
    inviteeEmail: input.inviteeEmail,
    inviteUrl,
    invitePath,
    campaignTitle: input.campaignTitle,
    organizationName: input.organizationName,
    programName: input.programName,
    invitedByEmail: input.invitedByEmail,
  });
  const result = await sendTransactionalEmail({
    to: input.inviteeEmail,
    subject: mail.subject,
    text: mail.text,
  });
  return { inviteUrl, emailResult: result };
}

function parseOptionalYmd(raw: string | null | undefined): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

/** Pending check + paid payouts reserve/clear campaign net. */
const PAYOUT_BALANCE_STATUSES = ["pending", "paid"] as const;

async function requireUser() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");
  return user;
}

function revalidate() {
  revalidatePath("/org/payments");
  revalidatePath("/organizer");
}

async function assertMember(paymentAccountId: string, userId: string) {
  const membership = await getPaymentMembership(userId, paymentAccountId);
  if (!membership) throw new Error("You do not have access to this payment account.");
  return membership;
}

/** Account admin: any campaign. Co-organizer: only campaigns they were invited to. */
async function assertCampaignAccess(
  paymentAccountId: string,
  campaignId: string,
  userId: string,
  role: string
) {
  if (role === "owner") return;
  const admin = createAdminClient();
  const { data } = await admin
    .from("payment_campaign_members")
    .select("id")
    .eq("payment_campaign_id", campaignId)
    .eq("payment_account_id", paymentAccountId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!data) {
    throw new Error("You do not have access to this campaign.");
  }
}

export async function createPaymentCampaign(input: {
  paymentAccountId: string;
  title: string;
  description?: string;
  startDate?: string | null;
  endDate?: string | null;
  /**
   * When true (default), Electronic Payment Fee is added on top at checkout.
   * When false, fee is deducted from the amount due.
   */
  payerCoversEpf?: boolean;
  /** Optional coach/teacher email to invite as co-organizer on this campaign only. */
  coOrganizerEmail?: string | null;
}) {
  const user = await requireUser();
  const membership = await assertMember(input.paymentAccountId, user.id);
  if (membership.role !== "owner") {
    throw new Error("Only the account admin can create campaigns.");
  }
  const title = input.title.trim();
  if (title.length < 1) throw new Error("Enter a campaign name.");

  const startDate = parseOptionalYmd(input.startDate);
  const endDate = parseOptionalYmd(input.endDate);
  if (startDate && endDate && endDate < startDate) {
    throw new Error("End date must be on or after the start date.");
  }

  const coEmail = input.coOrganizerEmail?.trim().toLowerCase() || "";
  if (coEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(coEmail)) {
    throw new Error("Enter a valid co-organizer email, or leave it blank.");
  }

  const payerCoversEpf = input.payerCoversEpf !== false;

  const admin = createAdminClient();
  let joinCode: string | null = null;
  try {
    joinCode = await allocatePaymentCampaignJoinCode(admin);
  } catch {
    joinCode = null;
  }

  const baseInsert = {
    payment_account_id: input.paymentAccountId,
    title,
    description: input.description?.trim() || null,
    start_date: startDate,
    end_date: endDate,
    payer_covers_epf: payerCoversEpf,
    status: "open" as const,
    created_by: user.id,
  };

  let data: { id: string; join_code: string | null } | null = null;
  let error: { message?: string } | null = null;

  {
    const first = await admin
      .from("payment_campaigns")
      .insert(joinCode ? { ...baseInsert, join_code: joinCode } : baseInsert)
      .select("id, join_code")
      .single();
    data = first.data;
    error = first.error;
    if (
      error?.message?.includes("join_code") &&
      joinCode &&
      !first.data
    ) {
      const retry = await admin
        .from("payment_campaigns")
        .insert(baseInsert)
        .select("id, join_code")
        .single();
      data = retry.data;
      error = retry.error;
    }
  }

  if (error || !data) {
    if (error?.message?.includes("payer_covers_epf")) {
      throw new Error(
        "Campaign fee setting column is missing. Run the payment campaign EPF migration in Supabase."
      );
    }
    throw new Error(error?.message ?? "Could not create campaign.");
  }

  let inviteToken: string | null = null;
  let inviteUrl: string | null = null;
  let emailSent = false;
  let emailError: string | null = null;
  let emailSkipped = false;
  if (coEmail) {
    const { data: invite, error: invErr } = await admin
      .from("payment_campaign_invites")
      .insert({
        payment_campaign_id: data.id,
        payment_account_id: input.paymentAccountId,
        email: coEmail,
        invited_by: user.id,
      })
      .select("token")
      .single();
    if (invErr || !invite) {
      throw new Error(
        invErr?.message ??
          "Campaign created, but co-organizer invite failed. Invite them from the campaign."
      );
    }
    inviteToken = invite.token as string;
    const { data: account } = await admin
      .from("payment_accounts")
      .select("organization_name, program_name")
      .eq("id", input.paymentAccountId)
      .maybeSingle();
    const sent = await sendCampaignCoOrganizerInviteEmail({
      token: inviteToken,
      inviteeEmail: coEmail,
      campaignTitle: title,
      organizationName:
        (account?.organization_name as string | undefined) || "Your organization",
      programName: (account?.program_name as string | null | undefined) ?? null,
      invitedByEmail: user.email ?? null,
    });
    inviteUrl = sent.inviteUrl;
    emailSent = sent.emailResult.ok;
    emailSkipped =
      !sent.emailResult.ok && Boolean(sent.emailResult.skipped);
    emailError = sent.emailResult.ok ? null : sent.emailResult.error;
  }

  // Client refreshes after create to avoid nested revalidate digests.
  return {
    id: data.id as string,
    inviteToken,
    inviteUrl,
    emailSent,
    emailError,
    emailSkipped,
  };
}

/** Update campaign name, description, or optional dates (account admin only). */
export async function updatePaymentCampaign(input: {
  paymentAccountId: string;
  campaignId: string;
  title: string;
  description?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  payerCoversEpf?: boolean;
}) {
  const user = await requireUser();
  const membership = await assertMember(input.paymentAccountId, user.id);
  if (membership.role !== "owner") {
    throw new Error("Only the account admin can edit a campaign.");
  }
  const title = input.title.trim();
  if (title.length < 1) throw new Error("Enter a campaign name.");

  const startDate = parseOptionalYmd(input.startDate);
  const endDate = parseOptionalYmd(input.endDate);
  if (startDate && endDate && endDate < startDate) {
    throw new Error("End date must be on or after the start date.");
  }

  const admin = createAdminClient();
  const patch: Record<string, unknown> = {
    title,
    description: input.description?.trim() || null,
    start_date: startDate,
    end_date: endDate,
  };
  if (typeof input.payerCoversEpf === "boolean") {
    patch.payer_covers_epf = input.payerCoversEpf;
  }
  const { error } = await admin
    .from("payment_campaigns")
    .update(patch)
    .eq("id", input.campaignId)
    .eq("payment_account_id", input.paymentAccountId);
  if (error) {
    if (error.message.includes("payer_covers_epf")) {
      throw new Error(
        "Campaign fee setting column is missing. Run the payment campaign EPF migration in Supabase."
      );
    }
    throw new Error(error.message);
  }
  revalidate();
}

const LOGO_URL_MAX = 2048;

/** Set or clear campaign logo URL (account admin or campaign co-organizer). */
export async function setPaymentCampaignLogo(input: {
  paymentAccountId: string;
  campaignId: string;
  logoUrl: string | null;
}) {
  const user = await requireUser();
  const membership = await assertMember(input.paymentAccountId, user.id);
  await assertCampaignAccess(
    input.paymentAccountId,
    input.campaignId,
    user.id,
    membership.role
  );

  let logoUrl: string | null = null;
  if (input.logoUrl != null && input.logoUrl.trim()) {
    logoUrl = input.logoUrl.trim();
    if (logoUrl.length > LOGO_URL_MAX) {
      throw new Error("Logo URL is too long.");
    }
    if (!/^https:\/\//i.test(logoUrl)) {
      throw new Error("Logo must be an https URL.");
    }
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("payment_campaigns")
    .update({ logo_url: logoUrl })
    .eq("id", input.campaignId)
    .eq("payment_account_id", input.paymentAccountId);
  if (error) {
    if (error.message.includes("logo_url")) {
      throw new Error(
        "Campaign logo column is missing. Run the payment campaign logo migration in Supabase."
      );
    }
    throw new Error(error.message);
  }
  // Client refreshes after logo save.
}

/** Invite a co-organizer to an existing payment campaign (account admin only). */
export async function invitePaymentCampaignCoOrganizer(input: {
  paymentAccountId: string;
  campaignId: string;
  email: string;
}) {
  const user = await requireUser();
  const membership = await assertMember(input.paymentAccountId, user.id);
  if (membership.role !== "owner") {
    throw new Error("Only the account admin can invite campaign co-organizers.");
  }
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Enter a valid email.");
  }
  const admin = createAdminClient();
  const { data: campaign } = await admin
    .from("payment_campaigns")
    .select("id, title")
    .eq("id", input.campaignId)
    .eq("payment_account_id", input.paymentAccountId)
    .maybeSingle();
  if (!campaign) throw new Error("Campaign not found.");

  const { data: account } = await admin
    .from("payment_accounts")
    .select("organization_name, program_name")
    .eq("id", input.paymentAccountId)
    .maybeSingle();

  const { data: invite, error } = await admin
    .from("payment_campaign_invites")
    .insert({
      payment_campaign_id: input.campaignId,
      payment_account_id: input.paymentAccountId,
      email,
      invited_by: user.id,
    })
    .select("token")
    .single();
  if (error || !invite) throw new Error(error?.message ?? "Could not invite.");

  const token = invite.token as string;
  const sent = await sendCampaignCoOrganizerInviteEmail({
    token,
    inviteeEmail: email,
    campaignTitle: (campaign.title as string) || "Payment campaign",
    organizationName:
      (account?.organization_name as string | undefined) || "Your organization",
    programName: (account?.program_name as string | null | undefined) ?? null,
    invitedByEmail: user.email ?? null,
  });

  if (!sent.emailResult.ok && !sent.emailResult.skipped) {
    throw new Error(
      `Invite was created, but the email could not be sent: ${sent.emailResult.error}. Share this link instead: ${sent.inviteUrl}`
    );
  }

  // Client refreshes after invite to avoid nested revalidate digests.
  return {
    token,
    inviteUrl: sent.inviteUrl,
    emailSent: sent.emailResult.ok,
    emailSkipped:
      !sent.emailResult.ok && Boolean(sent.emailResult.skipped),
    emailError: sent.emailResult.ok ? null : sent.emailResult.error,
  };
}

/** Auto-close open campaigns whose optional end date has passed (Central). */
export async function syncExpiredPaymentCampaigns(paymentAccountId: string) {
  const admin = createAdminClient();
  const { data: rows } = await admin
    .from("payment_campaigns")
    .select("id, status, end_date")
    .eq("payment_account_id", paymentAccountId)
    .eq("status", "open")
    .not("end_date", "is", null);
  const now = new Date();
  const toClose = (rows ?? []).filter((r) =>
    paymentCampaignShouldAutoClose(
      r.status as string,
      r.end_date as string | null,
      now
    )
  );
  if (toClose.length === 0) return { closed: 0 };
  const ids = toClose.map((r) => r.id as string);
  const { error } = await admin
    .from("payment_campaigns")
    .update({
      status: "closed",
      closed_at: now.toISOString(),
      closed_by: null,
    })
    .in("id", ids)
    .eq("status", "open");
  if (error) throw new Error(error.message);
  // Callers revalidate; avoid nested revalidate during other server actions
  // (can surface as opaque Server Components digest errors in production).
  return { closed: ids.length };
}

export async function closePaymentCampaign(input: {
  paymentAccountId: string;
  campaignId: string;
}) {
  const user = await requireUser();
  const membership = await assertMember(input.paymentAccountId, user.id);
  if (membership.role !== "owner") {
    throw new Error("Only the account admin can close a payment campaign.");
  }
  const admin = createAdminClient();
  const { error } = await admin
    .from("payment_campaigns")
    .update({
      status: "closed",
      closed_at: new Date().toISOString(),
      closed_by: user.id,
    })
    .eq("id", input.campaignId)
    .eq("payment_account_id", input.paymentAccountId)
    .eq("status", "open");
  if (error) throw new Error(error.message);
  revalidate();
}

export async function reopenPaymentCampaign(input: {
  paymentAccountId: string;
  campaignId: string;
}) {
  const user = await requireUser();
  const membership = await assertMember(input.paymentAccountId, user.id);
  if (membership.role !== "owner") {
    throw new Error("Only the account admin can reopen a payment campaign.");
  }
  const admin = createAdminClient();
  const { error } = await admin
    .from("payment_campaigns")
    .update({
      status: "open",
      closed_at: null,
      closed_by: null,
    })
    .eq("id", input.campaignId)
    .eq("payment_account_id", input.paymentAccountId)
    .eq("status", "closed");
  if (error) throw new Error(error.message);
  revalidate();
}

export async function getCampaignBalance(
  campaignId: string
): Promise<ReturnType<typeof computePaymentCampaignBalance>> {
  const admin = createAdminClient();
  const { data: campaign } = await admin
    .from("payment_campaigns")
    .select("id, last_payout_amount, last_payout_at")
    .eq("id", campaignId)
    .maybeSingle();
  if (!campaign) {
    return computePaymentCampaignBalance({
      collectedAmounts: [],
      paidOutAmounts: [],
    });
  }
  const { data: payments } = await admin
    .from("program_payments")
    .select("amount")
    .eq("payment_campaign_id", campaignId);
  const { data: payouts } = await admin
    .from("payment_campaign_payouts")
    .select("amount, status")
    .eq("payment_campaign_id", campaignId)
    .in("status", [...PAYOUT_BALANCE_STATUSES]);
  return computePaymentCampaignBalance({
    collectedAmounts: (payments ?? []).map((p) => Number(p.amount)),
    paidOutAmounts: (payouts ?? []).map((p) => Number(p.amount)),
    lastPayoutAmount: campaign.last_payout_amount,
    lastPayoutAt: campaign.last_payout_at,
  });
}

/**
 * Payout this campaign's current net only.
 * Check: pending until SuperAdmin mails (no fee).
 * Connect: transfers net after electronic transfer fee.
 */
export async function requestCampaignPayout(input: {
  paymentAccountId: string;
  campaignId: string;
  method: PayoutMethod;
}) {
  const user = await requireUser();
  const membership = await assertMember(input.paymentAccountId, user.id);
  if (membership.role !== "owner") {
    throw new Error("Only the account admin can request a campaign payout.");
  }
  if (!isPayoutMethod(input.method)) {
    throw new Error("Choose check or bank transfer.");
  }

  const admin = createAdminClient();
  const { data: account } = await admin
    .from("payment_accounts")
    .select(
      "id, organization_name, stripe_connect_account_id, stripe_connect_payouts_enabled, status"
    )
    .eq("id", input.paymentAccountId)
    .maybeSingle();
  if (!account || account.status !== "active") {
    throw new Error("Payment account is not active.");
  }

  const { data: campaign } = await admin
    .from("payment_campaigns")
    .select("id, title, payment_account_id, status")
    .eq("id", input.campaignId)
    .eq("payment_account_id", input.paymentAccountId)
    .maybeSingle();
  if (!campaign) throw new Error("Campaign not found.");

  const balance = await getCampaignBalance(input.campaignId);
  if (balance.netBalance < MIN_DONATION_DOLLARS) {
    throw new Error(
      `Nothing to payout (net balance must be at least $${MIN_DONATION_DOLLARS}).`
    );
  }

  const quote = computePayoutOptions(balance.netBalance);
  const option = input.method === "check" ? quote.check : quote.connect;

  if (input.method === "check") {
    const { error: insErr } = await admin.from("payment_campaign_payouts").insert({
      payment_campaign_id: input.campaignId,
      payment_account_id: input.paymentAccountId,
      method: "check",
      amount: option.grossAmount,
      fee_amount: 0,
      net_amount: option.netAmount,
      status: "pending",
      requested_by: user.id,
    });
    if (insErr) throw new Error(insErr.message);

    const now = new Date().toISOString();
    await admin
      .from("payment_campaigns")
      .update({
        last_payout_amount: option.netAmount,
        last_payout_at: now,
      })
      .eq("id", input.campaignId);

    revalidate();
    return {
      method: "check" as const,
      amount: option.grossAmount,
      feeAmount: 0,
      netAmount: option.netAmount,
      campaignTotal: balance.campaignTotal,
    };
  }

  const sk = process.env.STRIPE_SECRET_KEY;
  if (!sk) throw new Error("Stripe is not configured.");
  if (!account.stripe_connect_account_id) {
    throw new Error("Connect Stripe before using bank transfer.");
  }
  if (!account.stripe_connect_payouts_enabled) {
    throw new Error(
      "Stripe Connect onboarding is incomplete. Finish bank setup, then try again."
    );
  }
  if (option.netAmount < MIN_DONATION_DOLLARS) {
    throw new Error("Net after transfer fee is too small to send.");
  }

  const transferCents = Math.round(option.netAmount * 100);
  const stripe = new Stripe(sk);

  const { data: payoutRow, error: insErr } = await admin
    .from("payment_campaign_payouts")
    .insert({
      payment_campaign_id: input.campaignId,
      payment_account_id: input.paymentAccountId,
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
      amount: transferCents,
      currency: "usd",
      destination: account.stripe_connect_account_id,
      description: `H&H payment campaign: ${campaign.title}`,
      metadata: {
        hh_product: "program_payment",
        payment_account_id: input.paymentAccountId,
        payment_campaign_id: input.campaignId,
        payment_campaign_payout_id: payoutRow.id,
        payout_method: "connect",
        fee_amount: String(option.feeAmount),
      },
    });

    const now = new Date().toISOString();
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
      .eq("id", input.campaignId);

    revalidate();
    return {
      method: "connect" as const,
      amount: option.grossAmount,
      feeAmount: option.feeAmount,
      netAmount: option.netAmount,
      transferId: transfer.id,
      campaignTotal: balance.campaignTotal,
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Stripe transfer failed.";
    await admin
      .from("payment_campaign_payouts")
      .update({ status: "failed", failure_message: message })
      .eq("id", payoutRow.id);
    throw new Error(message);
  }
}

export async function startPaymentAccountConnectOnboarding(
  paymentAccountId: string
) {
  const user = await requireUser();
  const membership = await assertMember(paymentAccountId, user.id);
  if (membership.role !== "owner") {
    throw new Error("Only the account admin can connect Stripe.");
  }
  const sk = process.env.STRIPE_SECRET_KEY;
  if (!sk) throw new Error("Stripe is not configured.");
  const base =
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ||
    "http://localhost:3000";

  const admin = createAdminClient();
  const { data: account } = await admin
    .from("payment_accounts")
    .select(
      "id, organization_name, stripe_connect_account_id, school_state"
    )
    .eq("id", paymentAccountId)
    .maybeSingle();
  if (!account) throw new Error("Payment account not found.");

  const stripe = new Stripe(sk);
  let connectId = account.stripe_connect_account_id as string | null;
  if (!connectId) {
    const created = await stripe.accounts.create({
      type: "express",
      country: "US",
      email: user.email ?? undefined,
      business_profile: {
        name: account.organization_name,
        product_description:
          "School / organization program payments (not charitable donations)",
      },
      capabilities: {
        transfers: { requested: true },
      },
      metadata: {
        payment_account_id: paymentAccountId,
        hh_product: "program_payment",
      },
    });
    connectId = created.id;
    await admin
      .from("payment_accounts")
      .update({ stripe_connect_account_id: connectId })
      .eq("id", paymentAccountId);
  }

  const link = await stripe.accountLinks.create({
    account: connectId,
    refresh_url: `${base}/org/payments?connect=refresh`,
    return_url: `${base}/org/payments?connect=return`,
    type: "account_onboarding",
  });

  revalidate();
  return { url: link.url };
}

export async function refreshPaymentAccountConnectStatus(
  paymentAccountId: string
) {
  const user = await requireUser();
  await assertMember(paymentAccountId, user.id);
  const sk = process.env.STRIPE_SECRET_KEY;
  if (!sk) return { ok: false as const };

  const admin = createAdminClient();
  const { data: account } = await admin
    .from("payment_accounts")
    .select("stripe_connect_account_id")
    .eq("id", paymentAccountId)
    .maybeSingle();
  if (!account?.stripe_connect_account_id) return { ok: false as const };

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
  revalidate();
  return {
    ok: true as const,
    payoutsEnabled: Boolean(conn.payouts_enabled),
  };
}

/** Ensure a campaign has a public join code (creates one if missing). */
export async function ensurePaymentCampaignHasJoinCode(input: {
  paymentAccountId: string;
  campaignId: string;
}) {
  const user = await requireUser();
  const membership = await assertMember(input.paymentAccountId, user.id);
  await assertCampaignAccess(
    input.paymentAccountId,
    input.campaignId,
    user.id,
    membership.role
  );

  const admin = createAdminClient();
  const { data: campaign, error } = await admin
    .from("payment_campaigns")
    .select("id, join_code, payment_account_id")
    .eq("id", input.campaignId)
    .eq("payment_account_id", input.paymentAccountId)
    .maybeSingle();
  if (error?.message?.includes("join_code")) {
    throw new Error(
      "Join codes need a database update. Run the payment campaign participants migration in Supabase."
    );
  }
  if (!campaign) throw new Error("Campaign not found.");
  const code = await ensurePaymentCampaignJoinCode(
    admin,
    campaign.id as string,
    campaign.join_code as string | null
  );
  return { joinCode: code };
}

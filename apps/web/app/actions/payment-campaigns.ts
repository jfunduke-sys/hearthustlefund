"use server";

import { parseEventPassSettings, type EventPassSettingsInput } from "@heart-and-hustle/shared";
import { saveEventPassSettings } from "@/lib/event-passes";
import { revalidatePath } from "next/cache";
import Stripe from "stripe";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { campaignMoneyKey, stripeRefusedTransfer, TRANSFER_UNCONFIRMED, withMoneyLock } from "@/lib/money-lock";
import { MIN_DONATION_DOLLARS } from "@/lib/brand";
import { parseCampaignAmountDue } from "@/lib/campaign-amount";
import {
  canRefundProgramPayment,
  computePaymentCampaignBalance,
  computePayoutOptions,
  isPayoutMethod,
  paymentCampaignShouldAutoClose,
  eventShouldAutoClose,
  paymentCampaignKind,
  type PaymentCampaignKind,
  type PayoutMethod,
} from "@heart-and-hustle/shared";
import { getPaymentMembership } from "@/app/actions/payment-accounts";
import { buildPaymentCampaignCoOrganizerInviteEmail } from "@/lib/organizer-launch-emails";
import { sendTransactionalEmail } from "@/lib/send-transactional-email";
import {
  allocatePaymentCampaignJoinCode,
  ensurePaymentCampaignJoinCode,
} from "@/lib/payment-campaign-join-code";
import { allocateLightShowJoinCode } from "@/lib/event-tickets";
import { markProgramPaymentRefunded } from "@/lib/mark-program-payment-refunded";
import { isStripePaymentIntentId } from "@/lib/stripe-donation-fee";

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

function parseOptionalTime(raw: string | null | undefined): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  const m = s.match(/^(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) throw new Error("Enter a valid time.");
  return `${m[1]}:${m[2]}:${m[3] ?? "00"}`;
}

function parseOptionalMaxTickets(raw: unknown): number | null {
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error("Enter a ticket limit of at least 1, or leave it blank.");
  }
  return Math.floor(n);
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
  revalidatePath("/org/events");
  revalidatePath("/org/payouts");
  revalidatePath("/organizer");
}

async function assertMember(paymentAccountId: string, userId: string) {
  const membership = await getPaymentMembership(userId, paymentAccountId);
  if (!membership) throw new Error("You do not have access to this payment account.");
  return membership;
}

/** Account Admin: any campaign. Co-Organizer: only campaigns they were invited to. */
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

function parseCoOrganizerEmails(
  emails: string[] | null | undefined,
  legacySingle: string | null | undefined
): string[] {
  const raw = [
    ...(emails ?? []),
    ...(legacySingle ? [legacySingle] : []),
  ];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    for (const part of item.split(/[\s,;]+/)) {
      const email = part.trim().toLowerCase();
      if (!email) continue;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error(`Enter a valid co-organizer email (${email}).`);
      }
      if (seen.has(email)) continue;
      seen.add(email);
      out.push(email);
    }
  }
  return out;
}

export async function createPaymentCampaign(input: {
  paymentAccountId: string;
  title: string;
  description?: string;
  /** Optional team / club / activity name (separate from campaign title). */
  activityName?: string | null;
  /** Fixed amount each joining student owes on their personal pay link. */
  amountDue: number;
  startDate?: string | null;
  endDate?: string | null;
  /**
   * When true (default), Electronic Payment Fee is added on top at checkout.
   * When false, fee is deducted from the amount due.
   */
  payerCoversEpf?: boolean;
  /** Optional coach/teacher emails to invite as co-organizers on this campaign only. */
  coOrganizerEmails?: string[] | null;
  /** @deprecated Prefer coOrganizerEmails */
  coOrganizerEmail?: string | null;
  /** payment = dues/fees. event = tickets + door check-in. */
  kind?: PaymentCampaignKind | null;
  /** When true, event tickets are $0 and admit codes issue on join. */
  freeEvent?: boolean;
  /** Optional event capacity. Null means no cap. */
  maxTickets?: number | null;
  /** Free events only. Null follows the default. */
  requireVerifiedEmail?: boolean | null;
  /** Required for events. Calendar date of the event. */
  eventDate?: string | null;
  eventStartTime?: string | null;
  eventFinishTime?: string | null;
  passSettings?: EventPassSettingsInput | null;
  /** Events only: turn the flashlight show on from the start. */
  lightShowEnabled?: boolean;
}) {
  const user = await requireUser();
  const membership = await assertMember(input.paymentAccountId, user.id);
  if (membership.role !== "owner") {
    throw new Error("Only the account admin can create campaigns.");
  }
  const title = input.title.trim();
  if (title.length < 1) throw new Error("Enter a campaign name.");
  const activityName = input.activityName?.trim() || null;
  const kind = paymentCampaignKind(input.kind);
  const amountDue = parseCampaignAmountDue(
    kind,
    input.amountDue,
    input.freeEvent === true
  );
  const passSettings = parseEventPassSettings(input.passSettings, { kind, amountDue });
  if (!passSettings.ok) throw new Error(passSettings.error);

  const startDate = kind === "event" ? null : parseOptionalYmd(input.startDate);
  const endDate = kind === "event" ? null : parseOptionalYmd(input.endDate);
  if (startDate && endDate && endDate < startDate) {
    throw new Error("End date must be on or after the start date.");
  }
  const eventDate = kind === "event" ? parseOptionalYmd(input.eventDate) : null;
  if (kind === "event" && !eventDate) {
    throw new Error("Enter the event date.");
  }
  const eventStartTime =
    kind === "event" ? parseOptionalTime(input.eventStartTime) : null;
  const eventFinishTime =
    kind === "event" ? parseOptionalTime(input.eventFinishTime) : null;
  if (
    eventStartTime &&
    eventFinishTime &&
    eventFinishTime <= eventStartTime
  ) {
    throw new Error("Finish time must be after the start time.");
  }

  const coEmails = parseCoOrganizerEmails(
    input.coOrganizerEmails,
    input.coOrganizerEmail
  );

  const payerCoversEpf = input.payerCoversEpf !== false;

  const admin = createAdminClient();
  let joinCode: string | null = null;
  try {
    joinCode = await allocatePaymentCampaignJoinCode(admin);
  } catch {
    joinCode = null;
  }
  let lightShowJoinCode: string | null = null;
  if (kind === "event") {
    try {
      lightShowJoinCode = await allocateLightShowJoinCode(admin);
    } catch {
      lightShowJoinCode = null;
    }
  }

  const baseInsert: Record<string, unknown> = {
    payment_account_id: input.paymentAccountId,
    title,
    description: input.description?.trim() || null,
    amount_due: Math.round(amountDue * 100) / 100,
    start_date: startDate,
    end_date: endDate,
    payer_covers_epf: payerCoversEpf,
    status: "open" as const,
    created_by: user.id,
    kind,
  };
  if (activityName) baseInsert.activity_name = activityName;
  if (kind === "event") {
    const maxTickets = parseOptionalMaxTickets(input.maxTickets);
    if (maxTickets != null) baseInsert.max_tickets = maxTickets;
    if (amountDue === 0 && typeof input.requireVerifiedEmail === "boolean") {
      baseInsert.require_verified_email = input.requireVerifiedEmail;
    }
    baseInsert.event_date = eventDate;
    if (eventStartTime) baseInsert.event_start_time = eventStartTime;
    if (eventFinishTime) baseInsert.event_finish_time = eventFinishTime;
  }
  const lightShowEnabled = kind === "event" && input.lightShowEnabled === true;
  if (lightShowEnabled && !lightShowJoinCode) {
    throw new Error("Could not set up the flashlight show. Try again, or create the event without it.");
  }
  if (lightShowJoinCode) {
    baseInsert.light_show_join_code = lightShowJoinCode;
    baseInsert.light_show_enabled = lightShowEnabled;
  }

  let data: { id: string; join_code: string | null } | null = null;
  let error: { message?: string } | null = null;

  {
    const withJoin = joinCode
      ? { ...baseInsert, join_code: joinCode }
      : baseInsert;
    const first = await admin
      .from("payment_campaigns")
      .insert(withJoin)
      .select("id, join_code")
      .single();
    data = first.data;
    error = first.error;
    if (error && !first.data) {
      const errMsg = error.message ?? "";
      if (
        kind === "event" &&
        (errMsg.includes("kind") || errMsg.includes("light_show"))
      ) {
        throw new Error(
          "Event campaign columns are missing. Run the event ticketing migration in Supabase."
        );
      }
      const strip: Record<string, unknown> = { ...baseInsert };
      if (errMsg.includes("join_code")) delete strip.join_code;
      if (errMsg.includes("activity_name")) delete strip.activity_name;
      if (errMsg.includes("amount_due")) delete strip.amount_due;
      if (errMsg.includes("kind")) delete strip.kind;
      if (errMsg.includes("light_show_join_code")) delete strip.light_show_join_code;
      if (errMsg.includes("light_show_enabled")) delete strip.light_show_enabled;
      if (errMsg.includes("max_tickets")) delete strip.max_tickets;
      if (
        errMsg.includes("join_code") ||
        errMsg.includes("activity_name") ||
        errMsg.includes("amount_due") ||
        errMsg.includes("kind") ||
        errMsg.includes("light_show")
      ) {
        const retry = await admin
          .from("payment_campaigns")
          .insert(
            joinCode && !errMsg.includes("join_code")
              ? { ...strip, join_code: joinCode }
              : strip
          )
          .select("id, join_code")
          .single();
        data = retry.data;
        error = retry.error;
        if (
          error?.message?.includes("activity_name") &&
          strip.activity_name != null
        ) {
          delete strip.activity_name;
          const retry2 = await admin
            .from("payment_campaigns")
            .insert(strip)
            .select("id, join_code")
            .single();
          data = retry2.data;
          error = retry2.error;
        }
      }
    }
  }

  if (error || !data) {
    if (error?.message?.includes("amount_due")) {
      throw new Error(
        "Campaign amount-due column is missing. Run the payment campaign amount due migration in Supabase."
      );
    }
    if (error?.message?.includes("payer_covers_epf")) {
      throw new Error(
        "Campaign fee setting column is missing. Run the payment campaign EPF migration in Supabase."
      );
    }
    if (error?.message?.includes("activity_name")) {
      throw new Error(
        "Team/club/activity column is missing. Run the payment campaign activity name migration in Supabase."
      );
    }
    if (error?.message?.includes("kind") || error?.message?.includes("light_show")) {
      throw new Error(
        "Event campaign columns are missing. Run the event ticketing migration in Supabase."
      );
    }
    throw new Error(error?.message ?? "Could not create campaign.");
  }

  if (passSettings.value.doubleEnabled || passSettings.value.studentEnabled) {
    try {
      await saveEventPassSettings(data.id, user.id, passSettings.value);
    } catch (e) {
      await admin.from("payment_campaigns").delete().eq("id", data.id);
      throw e;
    }
  }

  let inviteToken: string | null = null;
  let inviteUrl: string | null = null;
  let emailSent = false;
  let emailError: string | null = null;
  let emailSkipped = false;
  let invitesSent = 0;
  if (coEmails.length > 0) {
    const { data: account } = await admin
      .from("payment_accounts")
      .select("organization_name, program_name")
      .eq("id", input.paymentAccountId)
      .maybeSingle();
    const orgName =
      (account?.organization_name as string | undefined) || "Your organization";
    const programName =
      (account?.program_name as string | null | undefined) ?? null;
    const inviteErrors: string[] = [];
    for (const coEmail of coEmails) {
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
        inviteErrors.push(coEmail);
        continue;
      }
      inviteToken = invite.token as string;
      const sent = await sendCampaignCoOrganizerInviteEmail({
        token: inviteToken,
        inviteeEmail: coEmail,
        campaignTitle: title,
        organizationName: orgName,
        programName,
        invitedByEmail: user.email ?? null,
      });
      inviteUrl = sent.inviteUrl;
      if (sent.emailResult.ok) {
        invitesSent += 1;
        emailSent = true;
      } else if (sent.emailResult.skipped) {
        emailSkipped = true;
      } else {
        emailError = sent.emailResult.error;
      }
    }
    if (inviteErrors.length === coEmails.length) {
      throw new Error(
        "Campaign created, but co-organizer invites failed. Invite them from the campaign."
      );
    }
  }

  // Client refreshes after create to avoid nested revalidate digests.
  return {
    id: data.id as string,
    inviteToken,
    inviteUrl,
    emailSent,
    emailError,
    emailSkipped,
    invitesSent,
    inviteCount: coEmails.length,
  };
}

/** Update campaign name, description, amount due, or optional dates (account admin only). */
export async function updatePaymentCampaign(input: {
  paymentAccountId: string;
  campaignId: string;
  title: string;
  description?: string | null;
  activityName?: string | null;
  amountDue?: number | null;
  startDate?: string | null;
  endDate?: string | null;
  payerCoversEpf?: boolean;
  freeEvent?: boolean;
  maxTickets?: number | null;
  /** Free events only. Null follows the default. */
  requireVerifiedEmail?: boolean | null;
  eventDate?: string | null;
  eventStartTime?: string | null;
  eventFinishTime?: string | null;
  passSettings?: EventPassSettingsInput | null;
}) {
  const user = await requireUser();
  const membership = await assertMember(input.paymentAccountId, user.id);
  if (membership.role !== "owner") {
    throw new Error("Only the account admin can edit a campaign.");
  }
  const title = input.title.trim();
  if (title.length < 1) throw new Error("Enter a campaign name.");

  const admin = createAdminClient();
  const { data: existingCampaign } = await admin
    .from("payment_campaigns")
    .select("kind, amount_due")
    .eq("id", input.campaignId)
    .eq("payment_account_id", input.paymentAccountId)
    .maybeSingle();
  const kind = paymentCampaignKind(existingCampaign?.kind);
  const startDate = kind === "event" ? null : parseOptionalYmd(input.startDate);
  const endDate = kind === "event" ? null : parseOptionalYmd(input.endDate);
  if (startDate && endDate && endDate < startDate) {
    throw new Error("End date must be on or after the start date.");
  }
  const eventDate = kind === "event" ? parseOptionalYmd(input.eventDate) : null;
  if (kind === "event" && !eventDate) {
    throw new Error("Enter the event date.");
  }
  const eventStartTime =
    kind === "event" ? parseOptionalTime(input.eventStartTime) : null;
  const eventFinishTime =
    kind === "event" ? parseOptionalTime(input.eventFinishTime) : null;
  if (
    eventStartTime &&
    eventFinishTime &&
    eventFinishTime <= eventStartTime
  ) {
    throw new Error("Finish time must be after the start time.");
  }
  const patch: Record<string, unknown> = {
    title,
    description: input.description?.trim() || null,
    start_date: startDate,
    end_date: endDate,
  };
  if (kind === "event") {
    patch.event_date = eventDate;
    patch.event_start_time = eventStartTime;
    patch.event_finish_time = eventFinishTime;
  }
  if (input.activityName !== undefined) {
    patch.activity_name = input.activityName?.trim() || null;
  }
  if (input.freeEvent === true || (input.amountDue !== undefined && input.amountDue !== null)) {
    patch.amount_due = parseCampaignAmountDue(
      kind,
      input.amountDue,
      input.freeEvent === true
    );
  }
  if (typeof input.payerCoversEpf === "boolean") {
    patch.payer_covers_epf = input.payerCoversEpf;
  }
  if (kind === "event" && input.maxTickets !== undefined) {
    patch.max_tickets = parseOptionalMaxTickets(input.maxTickets);
  }
  const nextAmount = Number(patch.amount_due ?? existingCampaign?.amount_due ?? 0);
  if (kind === "event" && nextAmount === 0 && input.requireVerifiedEmail !== undefined) {
    patch.require_verified_email = typeof input.requireVerifiedEmail === "boolean" ? input.requireVerifiedEmail : null;
  }
  const passSettings =
    kind === "event" && (input.passSettings || nextAmount === 0)
      ? parseEventPassSettings(input.passSettings, { kind, amountDue: nextAmount })
      : null;
  if (passSettings && !passSettings.ok) throw new Error(passSettings.error);
  const { error } = await admin
    .from("payment_campaigns")
    .update(patch)
    .eq("id", input.campaignId)
    .eq("payment_account_id", input.paymentAccountId);
  if (error) {
    if (error.message.includes("amount_due")) {
      throw new Error(
        "Campaign amount-due column is missing. Run the payment campaign amount due migration in Supabase."
      );
    }
    if (error.message.includes("payer_covers_epf")) {
      throw new Error(
        "Campaign fee setting column is missing. Run the payment campaign EPF migration in Supabase."
      );
    }
    if (error.message.includes("activity_name")) {
      throw new Error(
        "Team/club/activity column is missing. Run the payment campaign activity name migration in Supabase."
      );
    }
    if (error.message.includes("max_tickets")) {
      throw new Error(
        "Ticket capacity is not set up yet. Run the event ticketing safety migration in Supabase."
      );
    }
    throw new Error(error.message);
  }
  if (passSettings?.ok) {
    await saveEventPassSettings(input.campaignId, user.id, passSettings.value);
    revalidatePath(`/org/payments/c/${input.campaignId}`);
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
        "Campaign Logo column is missing. Run the payment campaign logo migration in Supabase."
      );
    }
    throw new Error(error.message);
  }
  // Client refreshes after logo save.
}

/** Invite one or more co-organizers to an existing payment campaign (account admin only). */
export async function invitePaymentCampaignCoOrganizer(input: {
  paymentAccountId: string;
  campaignId: string;
  email: string;
}) {
  const res = await invitePaymentCampaignCoOrganizers({
    paymentAccountId: input.paymentAccountId,
    campaignId: input.campaignId,
    emails: [input.email],
  });
  return {
    token: res.tokens[0] ?? null,
    inviteUrl: res.inviteUrls[0] ?? null,
    emailSent: res.emailSent,
    emailSkipped: res.emailSkipped,
    emailError: res.emailError,
  };
}

export async function invitePaymentCampaignCoOrganizers(input: {
  paymentAccountId: string;
  campaignId: string;
  emails: string[];
}) {
  const user = await requireUser();
  const membership = await assertMember(input.paymentAccountId, user.id);
  if (membership.role !== "owner") {
    throw new Error("Only the account admin can invite campaign co-organizers.");
  }
  const emails = parseCoOrganizerEmails(input.emails, null);
  if (emails.length < 1) throw new Error("Enter at least one email.");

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

  const orgName =
    (account?.organization_name as string | undefined) || "Your organization";
  const programName =
    (account?.program_name as string | null | undefined) ?? null;

  const tokens: string[] = [];
  const inviteUrls: string[] = [];
  let emailSent = false;
  let emailSkipped = false;
  let emailError: string | null = null;
  const failed: string[] = [];

  for (const email of emails) {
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
    if (error || !invite) {
      failed.push(email);
      continue;
    }
    const token = invite.token as string;
    tokens.push(token);
    const sent = await sendCampaignCoOrganizerInviteEmail({
      token,
      inviteeEmail: email,
      campaignTitle: (campaign.title as string) || "Payment campaign",
      organizationName: orgName,
      programName,
      invitedByEmail: user.email ?? null,
    });
    inviteUrls.push(sent.inviteUrl);
    if (sent.emailResult.ok) emailSent = true;
    else if (sent.emailResult.skipped) emailSkipped = true;
    else emailError = sent.emailResult.error;
  }

  if (tokens.length < 1) {
    throw new Error(
      failed.length
        ? `Could not invite: ${failed.join(", ")}`
        : "Could not invite."
    );
  }

  // Client refreshes after invite to avoid nested revalidate digests.
  return {
    tokens,
    inviteUrls,
    invitedCount: tokens.length,
    failedEmails: failed,
    emailSent,
    emailSkipped,
    emailError,
  };
}

/** Auto-close open payment campaigns past end date, and events past finish. */
export async function syncExpiredPaymentCampaigns(paymentAccountId: string) {
  const admin = createAdminClient();
  const { data: rows } = await admin
    .from("payment_campaigns")
    .select(
      "id, status, end_date, kind, event_date, event_start_time, event_finish_time"
    )
    .eq("payment_account_id", paymentAccountId)
    .eq("status", "open");
  const now = new Date();
  const toClose = (rows ?? []).filter((r) => {
    if (paymentCampaignKind(r.kind) === "event") {
      return eventShouldAutoClose({
        status: r.status as string,
        eventDate: (r.event_date as string | null) ?? null,
        eventStartTime: (r.event_start_time as string | null) ?? null,
        eventFinishTime: (r.event_finish_time as string | null) ?? null,
        now,
      });
    }
    return paymentCampaignShouldAutoClose(
      r.status as string,
      r.end_date as string | null,
      now
    );
  });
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
  const { data: existing } = await admin
    .from("payment_campaigns")
    .select("kind, event_date, event_start_time, event_finish_time, end_date")
    .eq("id", input.campaignId)
    .eq("payment_account_id", input.paymentAccountId)
    .maybeSingle();
  if (paymentCampaignKind(existing?.kind) === "event") {
    if (
      eventShouldAutoClose({
        status: "open",
        eventDate: (existing?.event_date as string | null) ?? null,
        eventStartTime: (existing?.event_start_time as string | null) ?? null,
        eventFinishTime: (existing?.event_finish_time as string | null) ?? null,
      })
    ) {
      throw new Error(
        "This event date or finish time has passed. Update the event date or finish time before reopening."
      );
    }
  } else if (
    paymentCampaignShouldAutoClose(
      "open",
      (existing?.end_date as string | null) ?? null
    )
  ) {
    throw new Error(
      "This campaign end date has passed. Update the end date before reopening."
    );
  }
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

async function getCampaignBalance(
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
  const paymentsFull = await admin
    .from("program_payments")
    .select("amount, refunded_at")
    .eq("payment_campaign_id", campaignId);
  let activePayments: Array<{ amount: number }> = [];
  if (paymentsFull.error?.message.includes("refunded_at")) {
    const basic = await admin
      .from("program_payments")
      .select("amount")
      .eq("payment_campaign_id", campaignId);
    activePayments = (basic.data ?? []).map((p) => ({
      amount: Number(p.amount),
    }));
  } else {
    if (paymentsFull.error) throw new Error(paymentsFull.error.message);
    activePayments = (paymentsFull.data ?? [])
      .filter((p) => !p.refunded_at)
      .map((p) => ({ amount: Number(p.amount) }));
  }
  const { data: payouts, error: payoutsErr } = await admin
    .from("payment_campaign_payouts")
    .select("amount, status")
    .eq("payment_campaign_id", campaignId)
    .in("status", [...PAYOUT_BALANCE_STATUSES]);
  // A failed read must never look like nothing was paid out.
  if (payoutsErr) throw new Error(payoutsErr.message);
  return computePaymentCampaignBalance({
    collectedAmounts: activePayments.map((p) => Number(p.amount)),
    paidOutAmounts: (payouts ?? []).map((p) => Number(p.amount)),
    lastPayoutAmount: campaign.last_payout_amount,
    lastPayoutAt: campaign.last_payout_at,
  });
}

/**
 * Account Admin refund for a campaign payment that is still covered by
 * unsettled net (not reserved by a pending/paid payout).
 */
export async function refundProgramPayment(input: {
  paymentAccountId: string;
  campaignId: string;
  paymentId: string;
}) {
  const user = await requireUser();
  await assertMember(input.paymentAccountId, user.id);
  return withMoneyLock(campaignMoneyKey(String(input.campaignId)), () => refundProgramPaymentLocked(input));
}

async function refundProgramPaymentLocked(input: {
  paymentAccountId: string;
  campaignId: string;
  paymentId: string;
}) {
  const user = await requireUser();
  const membership = await assertMember(input.paymentAccountId, user.id);
  if (membership.role !== "owner") {
    throw new Error("Only the Account Admin can refund payments.");
  }
  await assertCampaignAccess(
    input.paymentAccountId,
    input.campaignId,
    user.id,
    membership.role
  );

  const admin = createAdminClient();
  type PaymentRefundRow = {
    id: string;
    amount: number;
    stripe_payment_id: string;
    payment_campaign_id: string | null;
    payment_account_id: string | null;
    refunded_at?: string | null;
    payer_email?: string | null;
  };
  const paymentFull = await admin
    .from("program_payments")
    .select(
      "id, amount, stripe_payment_id, payment_campaign_id, payment_account_id, refunded_at, payer_email"
    )
    .eq("id", input.paymentId)
    .maybeSingle();
  let payment: PaymentRefundRow | null = null;
  if (paymentFull.error?.message.includes("refunded_at")) {
    const basic = await admin
      .from("program_payments")
      .select(
        "id, amount, stripe_payment_id, payment_campaign_id, payment_account_id, payer_email"
      )
      .eq("id", input.paymentId)
      .maybeSingle();
    if (basic.error) throw new Error(basic.error.message);
    payment = basic.data as PaymentRefundRow | null;
  } else if (paymentFull.error) {
    throw new Error(paymentFull.error.message);
  } else {
    payment = paymentFull.data as PaymentRefundRow | null;
  }
  if (!payment) throw new Error("Payment not found.");
  if (payment.payment_campaign_id !== input.campaignId) {
    throw new Error("Payment does not belong to this campaign.");
  }
  if (payment.payment_account_id !== input.paymentAccountId) {
    throw new Error("Payment does not belong to this account.");
  }
  if (payment.refunded_at) {
    throw new Error("This payment was already refunded.");
  }

  const balance = await getCampaignBalance(input.campaignId);
  if (
    !canRefundProgramPayment({
      amount: Number(payment.amount),
      netBalance: balance.netBalance,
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
        payment_account_id: input.paymentAccountId,
        payment_campaign_id: input.campaignId,
        program_payment_id: payment.id,
        refunded_by: user.id,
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

  revalidate();
  revalidatePath(`/org/payments/c/${input.campaignId}`);
  return {
    refundId: refund.id,
    amount: Number(payment.amount),
  };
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
  await assertMember(input.paymentAccountId, user.id);
  return withMoneyLock(campaignMoneyKey(String(input.campaignId)), () => requestCampaignPayoutLocked(input));
}

async function requestCampaignPayoutLocked(input: {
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
  if (campaign.status !== "closed") {
    throw new Error("Close this campaign or end the event before requesting a payout.");
  }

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
    }, { idempotencyKey: `payout-${payoutRow.id}` });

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

export async function startPaymentAccountConnectOnboarding(
  paymentAccountId: string
): Promise<{ url: string } | { error: string }> {
  try {
    const user = await requireUser();
    const membership = await assertMember(paymentAccountId, user.id);
    if (membership.role !== "owner") {
      return { error: "Only the account admin can connect Stripe." };
    }
    const sk = process.env.STRIPE_SECRET_KEY;
    if (!sk) return { error: "Stripe is not configured." };
    const base = appBaseUrl();

    const admin = createAdminClient();
    const { data: account } = await admin
      .from("payment_accounts")
      .select(
        "id, organization_name, stripe_connect_account_id, school_state"
      )
      .eq("id", paymentAccountId)
      .maybeSingle();
    if (!account) return { error: "Payment account not found." };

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
            "Organization program payments (not charitable donations)",
        },
        capabilities: {
          card_payments: { requested: true },
          transfers: { requested: true },
        },
        metadata: {
          payment_account_id: paymentAccountId,
          hh_product: "program_payment",
        },
      });
      connectId = created.id;
      const { error: saveError } = await admin
        .from("payment_accounts")
        .update({ stripe_connect_account_id: connectId })
        .eq("id", paymentAccountId);
      if (saveError) return { error: saveError.message };
    }

    const link = await stripe.accountLinks.create({
      account: connectId,
      refresh_url: `${base}/org/payouts?connect=refresh`,
      return_url: `${base}/org/payouts?connect=return`,
      type: "account_onboarding",
    });
    if (!link.url) return { error: "Stripe did not return a setup link." };
    // Client navigates to Stripe. Do not revalidatePath here — that can
    // swallow the returned URL behind a production Server Components digest.
    return { url: link.url };
  } catch (e) {
    const message =
      e instanceof Error ? e.message : "Could not start Stripe setup.";
    console.error("Payment Connect onboarding failed:", message);
    return { error: message };
  }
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
      "Join Codes need a database update. Run the payment campaign participants migration in Supabase."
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

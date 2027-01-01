import { createAdminClient } from "@/lib/supabase/admin";
import { campaignAmountAllowsJoin } from "@/lib/campaign-amount";
import { eventHasCapacity, fulfillFreeEventTicket } from "@/lib/event-tickets";
import {
  parsePersonName,
  paymentCampaignAcceptsNewPayments,
  paymentCampaignKind,
} from "@heart-and-hustle/shared";
import {
  isValidPaymentCampaignJoinCode,
  normalizePaymentCampaignJoinCode,
} from "@/lib/payment-campaign-join-code";
import { normalizePhoneDigits } from "@/lib/phone";
import { maybeSendPaymentJoinCopy } from "@/lib/participant-copy-email";
import { EmailVerificationError, loadVerifiedEmailSetting } from "@/lib/email-verification";
import { getSiteUrl } from "@/lib/site-config";

export type JoinPaymentCampaignResult = {
  token: string;
  participantId: string;
  studentName: string;
  amountDue: number;
  campaignTitle: string;
  organizationName: string;
  programName: string;
  /** True when this user already had a pay link for the campaign. */
  alreadyJoined?: boolean;
};

/**
 * Public / mobile: participant joins a payment campaign and gets a personal pay link
 * for the campaign's preset amount due. Credits payments to this participant.
 * Optional userId links the row for in-app dashboard access.
 */
export async function joinPaymentCampaignAndCreatePayLink(input: {
  joinCode: string;
  studentName: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  userId?: string | null;
  /** Defaults to team_dues; event_ticket reserved for future admission flows. */
  billKind?: "team_dues" | "event_ticket";
  /** Set only by server code that confirmed the caller controls `email`. */
  emailVerified?: boolean;
}): Promise<JoinPaymentCampaignResult> {
  const code = normalizePaymentCampaignJoinCode(input.joinCode);
  if (!isValidPaymentCampaignJoinCode(code)) {
    throw new Error("Enter a valid campaign join code.");
  }
  const parsedName = parsePersonName(
    {
      firstName: input.firstName,
      lastName: input.lastName,
      fullName: input.studentName,
    },
    "participant"
  );
  if (!parsedName.ok) {
    throw new Error(parsedName.error);
  }
  const studentName = parsedName.value.fullName;
  const firstName = parsedName.value.firstName;
  const lastName = parsedName.value.lastName;
  const email = input.email?.trim().toLowerCase() || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Enter a valid email, or leave it blank.");
  }
  const phoneRaw = input.phone?.trim() || "";
  const phoneDigits = phoneRaw ? normalizePhoneDigits(phoneRaw) : "";
  if (phoneRaw && phoneDigits.length < 10) {
    throw new Error("Enter a valid 10-digit U.S. phone, or leave it blank.");
  }
  const phone = phoneDigits.length >= 10 ? phoneDigits : null;
  const userId = input.userId?.trim() || null;
  let billKind: "team_dues" | "event_ticket" =
    input.billKind === "event_ticket" ? "event_ticket" : "team_dues";

  const admin = createAdminClient();
  const campaignSelect =
    "id, title, status, start_date, end_date, payment_account_id, join_code, created_by, amount_due, kind, event_date, event_start_time, event_finish_time";
  type JoinCampaignRow = {
    id: string;
    title: string;
    status: string;
    start_date: string | null;
    end_date: string | null;
    payment_account_id: string;
    join_code: string | null;
    created_by: string;
    amount_due: number | null;
    kind?: string | null;
    event_date?: string | null;
    event_start_time?: string | null;
    event_finish_time?: string | null;
  };
  let campaign: JoinCampaignRow | null = null;
  let campErr: { message?: string } | null = null;
  {
    const first = await admin
      .from("payment_campaigns")
      .select(campaignSelect)
      .eq("join_code", code)
      .maybeSingle();
    campaign = first.data as JoinCampaignRow | null;
    campErr = first.error;
    if (campErr?.message?.includes("kind")) {
      const fallback = await admin
        .from("payment_campaigns")
        .select(
          "id, title, status, start_date, end_date, payment_account_id, join_code, created_by, amount_due"
        )
        .eq("join_code", code)
        .maybeSingle();
      campaign = fallback.data as JoinCampaignRow | null;
      campErr = fallback.error;
    }
  }
  if (campErr?.message?.includes("amount_due")) {
    throw new Error(
      "Campaign amount-due column is missing. Run the payment campaign amount due migration in Supabase."
    );
  }
  if (!campaign) {
    throw new Error("Join Code not found. Check with your coach or organizer.");
  }
  if (paymentCampaignKind((campaign as { kind?: string | null }).kind) === "event") {
    billKind = "event_ticket";
  }
  if (
    !paymentCampaignAcceptsNewPayments({
      status: campaign.status as string,
      startDate: campaign.start_date as string | null,
      endDate: campaign.end_date as string | null,
      kind: (campaign as { kind?: string | null }).kind,
      eventDate: (campaign as { event_date?: string | null }).event_date,
      eventStartTime: (campaign as { event_start_time?: string | null })
        .event_start_time,
      eventFinishTime: (campaign as { event_finish_time?: string | null })
        .event_finish_time,
    })
  ) {
    throw new Error(
      "This campaign is closed or outside its dates. Ask your organizer."
    );
  }

  const amount = Number(campaign.amount_due);
  const campaignKind = paymentCampaignKind(
    (campaign as { kind?: string | null }).kind
  );
  if (!campaignAmountAllowsJoin(campaignKind, campaign.amount_due)) {
    throw new Error(
      campaignKind === "event"
        ? "This event does not have a ticket price set yet. Ask your organizer."
        : "This campaign does not have an amount due set yet. Ask your organizer."
    );
  }
  const joinAmount = Number.isFinite(amount) ? amount : 0;

  const { data: account } = await admin
    .from("payment_accounts")
    .select("id, status, organization_name, program_name")
    .eq("id", campaign.payment_account_id)
    .maybeSingle();
  if (!account || account.status === "cancelled" || account.status === "suspended") {
    throw new Error("This program is not accepting payments right now.");
  }

  // Idempotent for signed-in users: return existing pay link.
  if (userId) {
    const existing = await loadExistingMembership(
      admin,
      campaign.id as string,
      userId,
      {
        campaignTitle: campaign.title as string,
        organizationName: account.organization_name as string,
        programName: account.program_name as string,
        amountDue: joinAmount,
      }
    );
    if (existing) return { ...existing, alreadyJoined: true };
  }

  if (campaignKind === "event" && joinAmount === 0 && (await loadVerifiedEmailSetting("id", campaign.id as string))?.required) {
    if (!input.emailVerified || !email) {
      throw new EmailVerificationError(
        `This event needs a verified email. If you are not asked for a code, open ${getSiteUrl()}/pay/join/${code}`,
        403,
        true
      );
    }
    // One ticket per verified email. The caller proved they own it, so hand back the same one.
    const { data: prior, error: priorErr } = await admin
      .from("payment_campaign_participants")
      .select("id, full_name, program_bill_id, user_id")
      .eq("payment_campaign_id", campaign.id)
      .eq("email", email);
    if (priorErr) throw new Error(priorErr.message);
    for (const row of prior ?? []) {
      if (!row.program_bill_id || (row.user_id && row.user_id !== userId)) continue;
      const { data: bill } = await admin
        .from("program_bills")
        .select("unique_link_token, status")
        .eq("id", row.program_bill_id)
        .maybeSingle();
      if (!bill || bill.status !== "paid") continue;
      if (userId && !row.user_id) {
        await admin.from("payment_campaign_participants").update({ user_id: userId }).eq("id", row.id).is("user_id", null);
      }
      return {
        token: bill.unique_link_token as string,
        participantId: row.id as string,
        studentName: (row.full_name as string) || studentName,
        amountDue: 0,
        campaignTitle: campaign.title as string,
        organizationName: account.organization_name as string,
        programName: account.program_name as string,
        alreadyJoined: true,
      };
    }
  }

  if (
    campaignKind === "event" &&
    !(await eventHasCapacity(campaign.id as string))
  ) {
    throw new Error("This event is at capacity.");
  }

  const insertRow: Record<string, unknown> = {
    payment_campaign_id: campaign.id,
    payment_account_id: account.id,
    full_name: studentName,
    first_name: firstName,
    last_name: lastName,
    email,
    phone,
  };
  if (userId) insertRow.user_id = userId;

  let participant: { id: string } | null = null;
  let partErr: { message: string } | null = null;
  {
    const res = await admin
      .from("payment_campaign_participants")
      .insert(insertRow)
      .select("id")
      .single();
    participant = res.data as { id: string } | null;
    partErr = res.error;
    if (
      partErr &&
      (partErr.message.includes("first_name") ||
        partErr.message.includes("last_name"))
    ) {
      const withoutParts = { ...insertRow };
      delete withoutParts.first_name;
      delete withoutParts.last_name;
      const retry = await admin
        .from("payment_campaign_participants")
        .insert(withoutParts)
        .select("id")
        .single();
      participant = retry.data as { id: string } | null;
      partErr = retry.error;
    }
    if (
      partErr &&
      userId &&
      (partErr.message.includes("user_id") ||
        partErr.message.includes("idx_payment_campaign_participants_campaign_user"))
    ) {
      // Column missing or unique race — retry without user_id, or reload existing.
      const again = await loadExistingMembership(
        admin,
        campaign.id as string,
        userId,
        {
          campaignTitle: campaign.title as string,
          organizationName: account.organization_name as string,
          programName: account.program_name as string,
          amountDue: joinAmount,
        }
      );
      if (again) return { ...again, alreadyJoined: true };

      if (partErr.message.includes("user_id")) {
        const fallback = await admin
          .from("payment_campaign_participants")
          .insert({
            payment_campaign_id: campaign.id,
            payment_account_id: account.id,
            full_name: studentName,
            email,
            phone,
          })
          .select("id")
          .single();
        participant = fallback.data as { id: string } | null;
        partErr = fallback.error;
      }
    }
  }
  if (partErr || !participant) {
    throw new Error(partErr?.message ?? "Could not join campaign.");
  }

  const title = `${campaign.title} · ${studentName}`;
  const { data: bill, error: billErr } = await admin
    .from("program_bills")
    .insert({
      payment_account_id: account.id,
      payment_campaign_id: campaign.id,
      fundraiser_id: null,
      coach_id: campaign.created_by,
      athlete_id: null,
      payment_campaign_participant_id: participant.id,
      student_name: studentName,
      student_first_name: firstName,
      student_last_name: lastName,
      kind: billKind,
      status: "open",
      title,
      payer_name: null,
      payer_email: email,
      payer_phone: phone,
      sales_tax_org_acknowledged: true,
    })
    .select("id, unique_link_token")
    .single();

  if (
    billErr &&
    (billErr.message.includes("student_first_name") ||
      billErr.message.includes("student_last_name"))
  ) {
    const retryNames = await admin
      .from("program_bills")
      .insert({
        payment_account_id: account.id,
        payment_campaign_id: campaign.id,
        fundraiser_id: null,
        coach_id: campaign.created_by,
        athlete_id: null,
        payment_campaign_participant_id: participant.id,
        student_name: studentName,
        kind: billKind,
        status: "open",
        title,
        payer_name: null,
        payer_email: email,
        payer_phone: phone,
        sales_tax_org_acknowledged: true,
      })
      .select("id, unique_link_token")
      .single();
    if (!retryNames.error && retryNames.data) {
      return finishJoin({
        admin,
        billId: retryNames.data.id as string,
        token: retryNames.data.unique_link_token as string,
        participantId: participant.id,
        studentName,
        amount: joinAmount,
        campaignTitle: campaign.title as string,
        organizationName: account.organization_name as string,
        programName: account.program_name as string,
        lineTitle: title,
      });
    }
  }

  if (billErr || !bill) {
    // Kind constraint may reject event_ticket before migration — retry team_dues.
    if (
      billKind === "event_ticket" &&
      billErr?.message?.toLowerCase().includes("kind")
    ) {
      const retry = await admin
        .from("program_bills")
        .insert({
          payment_account_id: account.id,
          payment_campaign_id: campaign.id,
          fundraiser_id: null,
          coach_id: campaign.created_by,
          athlete_id: null,
          payment_campaign_participant_id: participant.id,
          student_name: studentName,
          student_first_name: firstName,
          student_last_name: lastName,
          kind: "team_dues",
          status: "open",
          title,
          payer_name: null,
          payer_email: email,
          payer_phone: phone,
          sales_tax_org_acknowledged: true,
        })
        .select("id, unique_link_token")
        .single();
      if (retry.error || !retry.data) {
        await admin
          .from("payment_campaign_participants")
          .delete()
          .eq("id", participant.id);
        throw new Error(retry.error?.message ?? "Could not create pay link.");
      }
      return finishJoin({
        admin,
        billId: retry.data.id as string,
        token: retry.data.unique_link_token as string,
        participantId: participant.id,
        studentName,
        amount: joinAmount,
        campaignTitle: campaign.title as string,
        organizationName: account.organization_name as string,
        programName: account.program_name as string,
        lineTitle: title,
      });
    }
    await admin
      .from("payment_campaign_participants")
      .delete()
      .eq("id", participant.id);
    throw new Error(billErr?.message ?? "Could not create pay link.");
  }

  return finishJoin({
    admin,
    billId: bill.id as string,
    token: bill.unique_link_token as string,
    participantId: participant.id,
    studentName,
    amount: joinAmount,
    campaignTitle: campaign.title as string,
    organizationName: account.organization_name as string,
    programName: account.program_name as string,
    lineTitle: title,
  });
}

async function finishJoin(input: {
  admin: ReturnType<typeof createAdminClient>;
  billId: string;
  token: string;
  participantId: string;
  studentName: string;
  amount: number;
  campaignTitle: string;
  organizationName: string;
  programName: string;
  lineTitle: string;
}): Promise<JoinPaymentCampaignResult> {
  const { error: lineErr } = await input.admin.from("program_bill_lines").insert({
    bill_id: input.billId,
    description: input.lineTitle,
    quantity: 1,
    unit_amount: input.amount,
    sort_order: 0,
  });
  if (lineErr) {
    await input.admin.from("program_bills").delete().eq("id", input.billId);
    await input.admin
      .from("payment_campaign_participants")
      .delete()
      .eq("id", input.participantId);
    throw new Error(lineErr.message);
  }

  await input.admin
    .from("payment_campaign_participants")
    .update({ program_bill_id: input.billId })
    .eq("id", input.participantId);

  if (input.amount === 0) {
    await fulfillFreeEventTicket(input.billId);
  }

  const { data: joinedParticipant } = await input.admin
    .from("payment_campaign_participants")
    .select("user_id, payment_campaign_id")
    .eq("id", input.participantId)
    .maybeSingle();
  const { data: joinedCampaign } = joinedParticipant?.payment_campaign_id
    ? await input.admin
        .from("payment_campaigns")
        .select("kind")
        .eq("id", joinedParticipant.payment_campaign_id)
        .maybeSingle()
    : { data: null };
  await maybeSendPaymentJoinCopy({
    userId: (joinedParticipant?.user_id as string | null) ?? null,
    campaignTitle: input.campaignTitle,
    organizationName: input.organizationName,
    payToken: input.token,
    isEvent: joinedCampaign?.kind === "event",
  }).catch(() => undefined);

  return {
    token: input.token,
    participantId: input.participantId,
    studentName: input.studentName,
    amountDue: input.amount,
    campaignTitle: input.campaignTitle,
    organizationName: input.organizationName,
    programName: input.programName,
  };
}

async function loadExistingMembership(
  admin: ReturnType<typeof createAdminClient>,
  campaignId: string,
  userId: string,
  meta: {
    campaignTitle: string;
    organizationName: string;
    programName: string;
    amountDue: number;
  }
): Promise<JoinPaymentCampaignResult | null> {
  const { data: row } = await admin
    .from("payment_campaign_participants")
    .select("id, full_name, program_bill_id")
    .eq("payment_campaign_id", campaignId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!row) return null;

  let token: string | null = null;
  if (row.program_bill_id) {
    const { data: bill } = await admin
      .from("program_bills")
      .select("unique_link_token")
      .eq("id", row.program_bill_id)
      .maybeSingle();
    token = (bill?.unique_link_token as string | undefined) ?? null;
  }
  if (!token) {
    const { data: bill } = await admin
      .from("program_bills")
      .select("unique_link_token")
      .eq("payment_campaign_participant_id", row.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    token = (bill?.unique_link_token as string | undefined) ?? null;
  }
  if (!token) return null;

  if (meta.amountDue === 0) {
    const billId =
      (row.program_bill_id as string | null) ||
      (
        await admin
          .from("program_bills")
          .select("id")
          .eq("payment_campaign_participant_id", row.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      ).data?.id;
    if (billId) await fulfillFreeEventTicket(billId as string);
  }

  return {
    token,
    participantId: row.id as string,
    studentName: (row.full_name as string) || "Participant",
    amountDue: meta.amountDue,
    campaignTitle: meta.campaignTitle,
    organizationName: meta.organizationName,
    programName: meta.programName,
  };
}

export async function lookupPaymentCampaignByJoinCode(joinCode: string) {
  const code = normalizePaymentCampaignJoinCode(joinCode);
  if (!isValidPaymentCampaignJoinCode(code)) {
    return { ok: false as const, error: "Enter a valid join code." };
  }
  const admin = createAdminClient();
  type LookupCampaignRow = {
    id: string;
    title: string;
    status: string;
    start_date: string | null;
    end_date: string | null;
    payment_account_id: string;
    join_code: string | null;
    amount_due: number | null;
    kind?: string | null;
    event_date?: string | null;
    event_start_time?: string | null;
    event_finish_time?: string | null;
  };
  let campaign: LookupCampaignRow | null = null;
  let campErr: { message?: string } | null = null;
  {
    const first = await admin
      .from("payment_campaigns")
      .select(
        "id, title, status, start_date, end_date, payment_account_id, join_code, amount_due, kind, event_date, event_start_time, event_finish_time"
      )
      .eq("join_code", code)
      .maybeSingle();
    campaign = first.data as LookupCampaignRow | null;
    campErr = first.error;
    if (campErr?.message?.includes("kind")) {
      const fallback = await admin
        .from("payment_campaigns")
        .select(
          "id, title, status, start_date, end_date, payment_account_id, join_code, amount_due"
        )
        .eq("join_code", code)
        .maybeSingle();
      campaign = fallback.data as LookupCampaignRow | null;
      campErr = fallback.error;
    }
  }
  if (campErr?.message?.includes("amount_due")) {
    return {
      ok: false as const,
      error:
        "Campaign amount-due column is missing. Run the payment campaign amount due migration in Supabase.",
    };
  }
  if (!campaign) {
    return { ok: false as const, error: "Join Code not found." };
  }
  if (
    !paymentCampaignAcceptsNewPayments({
      status: campaign.status as string,
      startDate: campaign.start_date as string | null,
      endDate: campaign.end_date as string | null,
      kind: (campaign as { kind?: string | null }).kind,
      eventDate: (campaign as { event_date?: string | null }).event_date,
      eventStartTime: (campaign as { event_start_time?: string | null })
        .event_start_time,
      eventFinishTime: (campaign as { event_finish_time?: string | null })
        .event_finish_time,
    })
  ) {
    return {
      ok: false as const,
      error: "This campaign is closed or outside its dates.",
    };
  }
  const kind = paymentCampaignKind((campaign as { kind?: string | null }).kind);
  const amountDue = Number(campaign.amount_due);
  if (!campaignAmountAllowsJoin(kind, campaign.amount_due)) {
    return {
      ok: false as const,
      error:
        kind === "event"
          ? "This event does not have a ticket price set yet. Ask your organizer."
          : "This campaign does not have an amount due set yet. Ask your organizer.",
    };
  }
  const joinAmountDue = Number.isFinite(amountDue) ? amountDue : 0;
  const { data: account } = await admin
    .from("payment_accounts")
    .select("organization_name, program_name, status")
    .eq("id", campaign.payment_account_id)
    .maybeSingle();
  if (!account || account.status === "cancelled" || account.status === "suspended") {
    return {
      ok: false as const,
      error: "This program is not accepting payments right now.",
    };
  }
  return {
    ok: true as const,
    campaignTitle: campaign.title as string,
    organizationName: account.organization_name as string,
    programName: account.program_name as string,
    joinCode: campaign.join_code as string,
    amountDue: joinAmountDue,
    kind,
  };
}

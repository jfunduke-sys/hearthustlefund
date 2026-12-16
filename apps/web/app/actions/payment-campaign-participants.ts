"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import { MIN_DONATION_DOLLARS } from "@/lib/brand";
import { paymentCampaignAcceptsNewPayments } from "@heart-and-hustle/shared";
import {
  isValidPaymentCampaignJoinCode,
  normalizePaymentCampaignJoinCode,
} from "@/lib/payment-campaign-join-code";
import { normalizePhoneDigits } from "@/lib/phone";

/**
 * Public: student/parent joins a payment campaign and gets a personal pay link
 * for the campaign's preset amount due. Credits payments to this participant.
 */
export async function joinPaymentCampaignAndCreatePayLink(input: {
  joinCode: string;
  studentName: string;
  email?: string | null;
  phone?: string | null;
}) {
  const code = normalizePaymentCampaignJoinCode(input.joinCode);
  if (!isValidPaymentCampaignJoinCode(code)) {
    throw new Error("Enter a valid campaign join code.");
  }
  const studentName = input.studentName.trim();
  if (studentName.length < 2) {
    throw new Error("Enter the participant name.");
  }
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

  const admin = createAdminClient();
  const { data: campaign, error: campErr } = await admin
    .from("payment_campaigns")
    .select(
      "id, title, status, start_date, end_date, payment_account_id, join_code, created_by, amount_due"
    )
    .eq("join_code", code)
    .maybeSingle();
  if (campErr?.message?.includes("amount_due")) {
    throw new Error(
      "Campaign amount-due column is missing. Run the payment campaign amount due migration in Supabase."
    );
  }
  if (!campaign) {
    throw new Error("Join Code not found. Check with your coach or organizer.");
  }
  if (
    !paymentCampaignAcceptsNewPayments({
      status: campaign.status as string,
      startDate: campaign.start_date as string | null,
      endDate: campaign.end_date as string | null,
    })
  ) {
    throw new Error(
      "This campaign is closed or outside its dates. Ask your organizer."
    );
  }

  const amount = Number(campaign.amount_due);
  if (!Number.isFinite(amount) || amount < MIN_DONATION_DOLLARS) {
    throw new Error(
      "This campaign does not have an amount due set yet. Ask your organizer."
    );
  }

  const { data: account } = await admin
    .from("payment_accounts")
    .select("id, status, organization_name, program_name")
    .eq("id", campaign.payment_account_id)
    .maybeSingle();
  if (!account || account.status === "cancelled" || account.status === "suspended") {
    throw new Error("This program is not accepting payments right now.");
  }

  const { data: participant, error: partErr } = await admin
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

  if (billErr || !bill) {
    await admin
      .from("payment_campaign_participants")
      .delete()
      .eq("id", participant.id);
    throw new Error(billErr?.message ?? "Could not create pay link.");
  }

  const { error: lineErr } = await admin.from("program_bill_lines").insert({
    bill_id: bill.id,
    description: title,
    quantity: 1,
    unit_amount: amount,
    sort_order: 0,
  });
  if (lineErr) {
    await admin.from("program_bills").delete().eq("id", bill.id);
    await admin
      .from("payment_campaign_participants")
      .delete()
      .eq("id", participant.id);
    throw new Error(lineErr.message);
  }

  await admin
    .from("payment_campaign_participants")
    .update({ program_bill_id: bill.id })
    .eq("id", participant.id);

  // Client navigates to the pay link; avoid nested revalidate digests.
  return {
    token: bill.unique_link_token as string,
    participantId: participant.id as string,
    studentName,
    amountDue: amount,
    campaignTitle: campaign.title as string,
    organizationName: account.organization_name as string,
    programName: account.program_name as string,
  };
}

export async function lookupPaymentCampaignByJoinCode(joinCode: string) {
  const code = normalizePaymentCampaignJoinCode(joinCode);
  if (!isValidPaymentCampaignJoinCode(code)) {
    return { ok: false as const, error: "Enter a valid join code." };
  }
  const admin = createAdminClient();
  const { data: campaign, error: campErr } = await admin
    .from("payment_campaigns")
    .select(
      "id, title, status, start_date, end_date, payment_account_id, join_code, amount_due"
    )
    .eq("join_code", code)
    .maybeSingle();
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
    })
  ) {
    return {
      ok: false as const,
      error: "This campaign is closed or outside its dates.",
    };
  }
  const amountDue = Number(campaign.amount_due);
  if (!Number.isFinite(amountDue) || amountDue < MIN_DONATION_DOLLARS) {
    return {
      ok: false as const,
      error:
        "This campaign does not have an amount due set yet. Ask your organizer.",
    };
  }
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
    amountDue,
  };
}

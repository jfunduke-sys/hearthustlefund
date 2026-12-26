"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { randomUUID } from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { assertSuperAdmin } from "@/app/actions/admin";
import { FUNDRAISING_SERVICES_AGREEMENT_DOC_VERSION } from "@/lib/fundraising-services-agreement-document";
import { DEFAULT_FEE_MODEL_FOR_NEW_REQUESTS } from "@heart-and-hustle/shared";
import { sendTransactionalEmail } from "@/lib/send-transactional-email";
import { notifySuperAdminOfFundraiserIntake } from "@/lib/notify-superadmin-intake";

export type AdminFundraiserInviteInput = {
  paymentAccountId: string;
  schoolName: string;
  schoolDistrict: string;
  schoolStreet: string;
  schoolCity: string;
  schoolState: string;
  schoolZip: string;
  sportClubActivity: string;
  adminFirstName: string;
  adminLastName: string;
  adminEmail: string;
  adminPhone: string;
  estimatedAthletes: number;
  estimatedGoal: number;
  wantsCampaignGroups: boolean;
  startDate: string;
  endDate: string;
  notes?: string | null;
};

function clean(v: unknown): string {
  return String(v ?? "").trim();
}

function appBaseUrl() {
  return (
    process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, "") ||
    "https://www.hearthustlefund.com"
  );
}

function validateInvite(input: AdminFundraiserInviteInput): string | null {
  if (!clean(input.schoolName)) return "School/organization name is required.";
  if (!clean(input.schoolDistrict))
    return "School district or organization is required.";
  if (!clean(input.schoolStreet)) return "Street address is required.";
  if (!clean(input.schoolCity)) return "City is required.";
  if (clean(input.schoolState).toUpperCase() !== "IL")
    return "Fundraising campaigns are currently available in Illinois only.";
  if (clean(input.schoolZip).replace(/\D/g, "").length < 5)
    return "ZIP code must include at least 5 digits.";
  if (!clean(input.sportClubActivity))
    return "Sport, club, or activity is required.";
  if (!clean(input.adminFirstName) || !clean(input.adminLastName))
    return "Organizer first and last name are required.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean(input.adminEmail)))
    return "Enter a valid organizer email.";
  if (clean(input.adminPhone).replace(/\D/g, "").length < 10)
    return "Phone number must include at least 10 digits.";
  if (!Number.isFinite(input.estimatedAthletes) || input.estimatedAthletes < 1)
    return "Enter a valid estimated number of participants.";
  if (!Number.isFinite(input.estimatedGoal) || input.estimatedGoal <= 0)
    return "Enter a valid estimated fundraising goal.";
  if (!clean(input.startDate) || !clean(input.endDate))
    return "Fundraiser start and end dates are required.";
  if (clean(input.endDate) < clean(input.startDate))
    return "End date must be on or after the start date.";
  return null;
}

export async function adminCreateFundraiserSignInvite(
  input: AdminFundraiserInviteInput
): Promise<{ signUrl: string; emailSent: boolean; emailError: string | null }> {
  const user = await assertSuperAdmin();
  const error = validateInvite(input);
  if (error) throw new Error(error);

  const admin = createAdminClient();
  const { data: account } = await admin
    .from("payment_accounts")
    .select("id, status, organization_name")
    .eq("id", input.paymentAccountId)
    .maybeSingle();
  if (!account) throw new Error("Organization account not found.");
  if (account.status !== "active") {
    throw new Error("Fundraisers can only be started for an active organization.");
  }

  const token = `${randomUUID()}${randomUUID()}`.replace(/-/g, "");
  const { error: insertError } = await admin
    .from("admin_fundraiser_sign_invites")
    .insert({
      token,
      payment_account_id: input.paymentAccountId,
      school_name: clean(input.schoolName),
      school_district: clean(input.schoolDistrict),
      school_street: clean(input.schoolStreet),
      school_city: clean(input.schoolCity),
      school_state: clean(input.schoolState).toUpperCase(),
      school_zip: clean(input.schoolZip),
      sport_club_activity: clean(input.sportClubActivity),
      admin_first_name: clean(input.adminFirstName),
      admin_last_name: clean(input.adminLastName),
      admin_email: clean(input.adminEmail).toLowerCase(),
      admin_phone: clean(input.adminPhone),
      estimated_athletes: Math.round(input.estimatedAthletes),
      estimated_goal: Math.round(input.estimatedGoal * 100) / 100,
      wants_campaign_groups: Boolean(input.wantsCampaignGroups),
      fundraiser_start_date: clean(input.startDate),
      fundraiser_end_date: clean(input.endDate),
      kickoff_setup_preference: "self_run",
      notes: clean(input.notes) || null,
      status: "pending",
      created_by: user.id,
    });
  if (insertError) throw new Error(insertError.message);

  const signUrl = `${appBaseUrl()}/fundraiser-sign/${token}`;
  const emailResult = await sendTransactionalEmail({
    to: clean(input.adminEmail),
    subject: "Please sign the Heart & Hustle Fundraiser Agreement",
    text: `Heart & Hustle started a fundraiser for ${clean(input.schoolName)} · ${clean(input.sportClubActivity)}.

Please review and e-sign the Fundraiser Agreement:
${signUrl}

Heart & Hustle cannot sign this agreement for you. After you sign, SuperAdmin will review the request and email the HH setup code if it is approved.

Questions: jason.fundukian@hearthustlefund.com`,
  });

  revalidatePath(`/admin/organizations/${input.paymentAccountId}`);
  return {
    signUrl,
    emailSent: emailResult.ok,
    emailError: emailResult.ok ? null : emailResult.error,
  };
}

export async function getFundraiserSignInvite(token: string) {
  const admin = createAdminClient();
  const { data } = await admin
    .from("admin_fundraiser_sign_invites")
    .select("*")
    .eq("token", token)
    .maybeSingle();
  return data;
}

export async function signAdminFundraiserInvite(input: {
  token: string;
  signerName: string;
  signerTitle: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const signerName = clean(input.signerName);
  const signerTitle = clean(input.signerTitle);
  if (!signerName) {
    return {
      ok: false,
      error: "Type your full legal name to sign the Fundraiser Agreement.",
    };
  }
  if (!signerTitle) {
    return { ok: false, error: "Enter your title/role." };
  }

  const admin = createAdminClient();
  const { data: invite } = await admin
    .from("admin_fundraiser_sign_invites")
    .select("*")
    .eq("token", input.token)
    .maybeSingle();
  if (!invite) return { ok: false, error: "This sign link is not valid." };
  if (invite.status === "cancelled") {
    return { ok: false, error: "This sign link is no longer valid." };
  }
  if (invite.status !== "pending") {
    return { ok: false, error: "This Fundraiser Agreement is already signed." };
  }

  const h = headers();
  const ip =
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    h.get("x-real-ip")?.trim() ||
    null;
  const userAgent = h.get("user-agent")?.slice(0, 500) ?? null;
  const now = new Date().toISOString();
  const version = FUNDRAISING_SERVICES_AGREEMENT_DOC_VERSION;

  const { data: created, error: createErr } = await admin
    .from("organization_agreements")
    .insert({
      organization_name: invite.school_district || invite.school_name,
      school_state: invite.school_state,
      school_name: invite.school_name,
      sport_club_activity: invite.sport_club_activity,
      campaign_start_date: invite.fundraiser_start_date,
      campaign_end_date: invite.fundraiser_end_date,
      agreement_version: version,
      signer_name: signerName,
      signer_title: signerTitle,
      signer_email: invite.admin_email,
      signed_at: now,
      signed_ip: ip,
      signed_user_agent: userAgent,
      estimated_target_gross: invite.estimated_goal,
      fee_model: DEFAULT_FEE_MODEL_FOR_NEW_REQUESTS,
    })
    .select("id")
    .single();
  if (createErr || !created?.id) {
    return {
      ok: false,
      error: createErr?.message || "Could not save the signed agreement.",
    };
  }

  const adminFull = `${invite.admin_first_name} ${invite.admin_last_name}`.trim();
  const notes = [
    invite.notes?.trim() || "",
    `Started by SuperAdmin for payment account ${invite.payment_account_id}. Organizer e-signed from the SuperAdmin sign link.`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const { data: requestRow, error: insertError } = await admin
    .from("school_requests")
    .insert({
      school_name: invite.school_name,
      school_district: invite.school_district,
      school_street: invite.school_street,
      school_city: invite.school_city,
      school_state: invite.school_state,
      school_zip: invite.school_zip,
      school_address: `${invite.school_street}, ${invite.school_city}, ${invite.school_state} ${invite.school_zip}`,
      sport_club_activity: invite.sport_club_activity,
      admin_name: adminFull,
      admin_first_name: invite.admin_first_name,
      admin_last_name: invite.admin_last_name,
      admin_email: invite.admin_email,
      admin_phone: invite.admin_phone,
      estimated_athletes: invite.estimated_athletes,
      estimated_goal: invite.estimated_goal,
      wants_campaign_groups: invite.wants_campaign_groups,
      fundraiser_start_date: invite.fundraiser_start_date,
      fundraiser_end_date: invite.fundraiser_end_date,
      kickoff_setup_preference: invite.kickoff_setup_preference,
      notes,
      status: "pending",
      organization_agreement_id: created.id,
      signer_name: signerName,
      signer_title: signerTitle,
      fsa_intake_version: version,
      fsa_intake_acknowledged_at: now,
      fee_model: DEFAULT_FEE_MODEL_FOR_NEW_REQUESTS,
    })
    .select("id")
    .single();

  if (insertError || !requestRow?.id) {
    await admin.from("organization_agreements").delete().eq("id", created.id);
    return {
      ok: false,
      error: insertError?.message || "Could not create the fundraiser request.",
    };
  }

  await admin
    .from("organization_agreements")
    .update({ school_request_id: requestRow.id })
    .eq("id", created.id);

  await admin
    .from("admin_fundraiser_sign_invites")
    .update({
      status: "signed",
      signed_at: now,
      school_request_id: requestRow.id,
    })
    .eq("id", invite.id);

  try {
    await notifySuperAdminOfFundraiserIntake({
      requestId: requestRow.id as string,
      schoolName: invite.school_name,
      district: invite.school_district,
      activity: invite.sport_club_activity,
      contactName: adminFull,
      email: invite.admin_email,
      phone: invite.admin_phone,
      city: invite.school_city,
      state: invite.school_state,
      startDate: invite.fundraiser_start_date,
      endDate: invite.fundraiser_end_date,
      estimatedGoal: Number(invite.estimated_goal),
      signerName,
      signerTitle,
      notes,
      submittedAt: now,
    });
  } catch {
    // Intake notice is best-effort.
  }

  revalidatePath("/admin");
  revalidatePath("/admin/inbox/fundraisers");
  return { ok: true };
}

"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { revokeParticipantAccessForFundraiser } from "@/lib/participant-auth-closeout";
import { isFeeModel } from "@heart-and-hustle/shared";
import {
  buildFundraiserLaunchEmail,
  buildPaymentLaunchEmail,
} from "@/lib/organizer-launch-emails";
import { sendTransactionalEmail } from "@/lib/send-transactional-email";

export async function assertSuperAdmin() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const expected = process.env.SUPERADMIN_EMAIL?.toLowerCase().trim();
  if (!user?.email || !expected || user.email.toLowerCase().trim() !== expected) {
    throw new Error("Unauthorized");
  }
  return user;
}

function randomCodeSegment(len: number) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < len; i++) {
    s += chars[Math.floor(Math.random() * chars.length)]!;
  }
  return s;
}

async function uniqueFundraiserCode(admin: ReturnType<typeof createAdminClient>) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = `HH-${randomCodeSegment(4)}-${randomCodeSegment(4)}`;
    const { data } = await admin
      .from("fundraiser_codes")
      .select("id")
      .eq("code", code)
      .maybeSingle();
    if (!data) return code;
  }
  throw new Error("Could not generate a unique code");
}

export async function approveAndGenerateCode(requestId: string) {
  const user = await assertSuperAdmin();
  const admin = createAdminClient();
  const { data: req, error: reqErr } = await admin
    .from("school_requests")
    .select("*")
    .eq("id", requestId)
    .single();
  if (reqErr || !req) throw new Error(reqErr?.message || "Request not found");

  const coachEmail = req.admin_email?.trim().toLowerCase();
  if (!coachEmail) {
    throw new Error(
      "School request has no Organizer / contact email. Update the request before approving."
    );
  }

  const code = await uniqueFundraiserCode(admin);
  const { error: codeErr } = await admin.from("fundraiser_codes").insert({
    code,
    created_by: user.id,
    assigned_to_email: coachEmail,
    school_request_id: req.id,
    used: false,
  });
  if (codeErr) throw new Error(codeErr.message);

  const { error: upErr } = await admin
    .from("school_requests")
    .update({ status: "approved", paperwork_returned: true })
    .eq("id", requestId);
  if (upErr) throw new Error(upErr.message);

  const mail = buildFundraiserLaunchEmail({
    code,
    coachEmail,
    schoolName: req.school_name,
    activityName: req.sport_club_activity,
    startDate: req.fundraiser_start_date,
    endDate: req.fundraiser_end_date,
  });
  const emailResult = await sendTransactionalEmail({
    to: coachEmail,
    subject: mail.subject,
    text: mail.text,
  });

  revalidatePath("/admin");
  return {
    code,
    emailSent: emailResult.ok,
    emailError: emailResult.ok ? null : emailResult.error,
    emailSkipped: !emailResult.ok && Boolean(emailResult.skipped),
  };
}

export async function rejectRequest(requestId: string, notes: string) {
  await assertSuperAdmin();
  const admin = createAdminClient();
  const { error } = await admin
    .from("school_requests")
    .update({ status: "rejected", notes: notes.trim() || null })
    .eq("id", requestId);
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
}

function isValidCoachEmail(raw: string) {
  const e = raw.trim().toLowerCase();
  if (!e || e.length > 254) return null;
  // pragmatic email check — Organizer must use this exact address at signup
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return null;
  return e;
}

export async function generateStandaloneCode(assignedEmail: string) {
  const user = await assertSuperAdmin();
  const coachEmail = isValidCoachEmail(assignedEmail);
  if (!coachEmail) {
    throw new Error("Enter a valid Organizer email. The code only works for that account.");
  }
  const admin = createAdminClient();
  const code = await uniqueFundraiserCode(admin);
  const { error } = await admin.from("fundraiser_codes").insert({
    code,
    created_by: user.id,
    assigned_to_email: coachEmail,
    school_request_id: null,
    used: false,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
  return { code };
}

async function uniquePaymentAccountCode(
  admin: ReturnType<typeof createAdminClient>
) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = `PP-${randomCodeSegment(4)}-${randomCodeSegment(4)}`;
    const { data } = await admin
      .from("payment_account_codes")
      .select("id")
      .eq("code", code)
      .maybeSingle();
    if (!data) return code;
  }
  throw new Error("Could not generate a unique payment-collection code");
}

export async function approvePaymentRequest(requestId: string) {
  const user = await assertSuperAdmin();
  const admin = createAdminClient();
  const { data: req, error: reqErr } = await admin
    .from("payment_requests")
    .select("*")
    .eq("id", requestId)
    .single();
  if (reqErr || !req) throw new Error(reqErr?.message || "Request not found");

  const email = req.admin_email?.trim().toLowerCase();
  if (!email) {
    throw new Error("Payment request has no contact email.");
  }

  const code = await uniquePaymentAccountCode(admin);
  const { error: codeErr } = await admin.from("payment_account_codes").insert({
    code,
    created_by: user.id,
    assigned_to_email: email,
    payment_request_id: req.id,
    used: false,
  });
  if (codeErr) throw new Error(codeErr.message);

  const { error: upErr } = await admin
    .from("payment_requests")
    .update({ status: "approved" })
    .eq("id", requestId);
  if (upErr) throw new Error(upErr.message);

  const mail = buildPaymentLaunchEmail({
    code,
    email,
    organizationName: req.organization_name,
    programName: req.program_name,
    adminName: req.admin_name,
  });
  const emailResult = await sendTransactionalEmail({
    to: email,
    subject: mail.subject,
    text: mail.text,
  });

  revalidatePath("/admin");
  return {
    code,
    email,
    emailSent: emailResult.ok,
    emailError: emailResult.ok ? null : emailResult.error,
    emailSkipped: !emailResult.ok && Boolean(emailResult.skipped),
  };
}

export async function rejectPaymentRequest(requestId: string, notes: string) {
  await assertSuperAdmin();
  const admin = createAdminClient();
  const { error } = await admin
    .from("payment_requests")
    .update({ status: "rejected", notes: notes.trim() || null })
    .eq("id", requestId);
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
}

export async function setFundraiserStatus(
  fundraiserId: string,
  status: "active" | "completed" | "cancelled"
) {
  await assertSuperAdmin();
  const admin = createAdminClient();
  const closedAt =
    status === "completed" || status === "cancelled"
      ? new Date().toISOString()
      : null;
  const { error } = await admin
    .from("fundraisers")
    .update({
      status,
      closed_at: status === "active" ? null : closedAt,
      ...(status === "active" ? { participant_access_revoked_at: null } : {}),
    })
    .eq("id", fundraiserId);
  if (error) throw new Error(error.message);

  if (status === "completed" || status === "cancelled") {
    // Campaign-scoped participant access: unlink auth, purge contacts, delete
    // orphaned Auth users. Idempotent if the daily grace cron already ran.
    await revokeParticipantAccessForFundraiser(admin, fundraiserId, {
      deleteContacts: true,
    });
  }

  revalidatePath("/admin");
  revalidatePath(`/admin/fundraisers/${fundraiserId}`);
}

export async function updateFundraiserComplianceNotes(
  fundraiserId: string,
  notes: string
) {
  await assertSuperAdmin();
  const admin = createAdminClient();
  const { error } = await admin
    .from("fundraisers")
    .update({ admin_compliance_notes: notes.trim() || null })
    .eq("id", fundraiserId);
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
  revalidatePath(`/admin/fundraisers/${fundraiserId}`);
}

/**
 * SuperAdmin-only: switch a fundraiser between legacy 90/10 and 100% back.
 * New requests always use keep_100; legacy campaigns may still be on split_90_10.
 * Use Keep 100% only on dedicated test fundraisers while Fall campaigns run.
 */
export async function setFundraiserFeeModel(
  fundraiserId: string,
  feeModel: "split_90_10" | "keep_100"
) {
  await assertSuperAdmin();
  if (feeModel !== "split_90_10" && feeModel !== "keep_100") {
    throw new Error("Invalid fee model.");
  }
  const admin = createAdminClient();

  const { data: fr, error: frErr } = await admin
    .from("fundraisers")
    .select("id, code_used")
    .eq("id", fundraiserId)
    .maybeSingle();
  if (frErr || !fr) throw new Error("Fundraiser not found.");

  if (fr.code_used) {
    const { data: codeRow } = await admin
      .from("fundraiser_codes")
      .select("school_request_id")
      .eq("code", fr.code_used)
      .maybeSingle();
    if (codeRow?.school_request_id) {
      const { data: sr } = await admin
        .from("school_requests")
        .select("fee_model, fsa_intake_version")
        .eq("id", codeRow.school_request_id)
        .maybeSingle();
      const intakeVersion = Number(sr?.fsa_intake_version);
      if (
        isFeeModel(sr?.fee_model) &&
        Number.isFinite(intakeVersion) &&
        intakeVersion >= 13
      ) {
        throw new Error(
          "This campaign’s fee structure was chosen on the request form and locked into the signed agreement. It cannot be changed after the campaign starts."
        );
      }
    }
  }
  const { error } = await admin
    .from("fundraisers")
    .update({ fee_model: feeModel })
    .eq("id", fundraiserId);
  if (error) throw new Error(error.message);
  revalidatePath("/admin");
  revalidatePath(`/admin/fundraisers/${fundraiserId}`);
}

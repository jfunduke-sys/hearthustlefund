"use server";

import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { PAYMENT_COLLECTION_AGREEMENT_DOC_VERSION } from "@/lib/payment-collection-agreement-document";
import {
  isUsStateCode,
  PAYMENT_ACCOUNT_DUPLICATE_PUBLIC_MESSAGE,
  PAYMENT_ACCOUNT_EMAIL_IN_USE_PUBLIC_MESSAGE,
} from "@heart-and-hustle/shared";
import {
  findPaymentEmailConflicts,
  findPaymentEntityDuplicates,
  hasBlockingPaymentDuplicate,
  hasBlockingPaymentEmailConflict,
} from "@/lib/payment-account-duplicates";
import { notifySuperAdminOfPaymentIntake } from "@/lib/notify-superadmin-intake";

export type PaymentRequestInput = {
  organization_name: string;
  school_district: string;
  school_street: string;
  school_city: string;
  school_state: string;
  school_zip: string;
  program_name: string;
  admin_first_name: string;
  admin_last_name: string;
  admin_email: string;
  admin_phone: string;
  notes: string | null;
  signer_name: string;
  signer_title: string;
  sales_tax_org_acknowledged: boolean;
  /**
   * organization_registration = Organization Account / Main Organizer signup.
   * payment_collection = individual payment-collection request.
   */
  request_source?: "organization_registration" | "payment_collection";
};

function clean(v: unknown): string {
  return String(v ?? "").trim();
}

function validate(input: PaymentRequestInput): string | null {
  if (!clean(input.organization_name)) return "Organization name is required.";
  if (!clean(input.school_district))
    return "School district or organization is required.";
  if (!clean(input.school_street)) return "Street address is required.";
  if (!clean(input.school_city)) return "City is required.";
  if (!clean(input.school_state)) return "State is required.";
  if (!isUsStateCode(input.school_state)) {
    return "Select a valid US state.";
  }
  if (clean(input.school_zip).replace(/\D/g, "").length < 5)
    return "ZIP code must include at least 5 digits.";
  if (!clean(input.admin_first_name)) return "First Name is required.";
  if (!clean(input.admin_last_name)) return "Last Name is required.";
  if (!clean(input.admin_email)) return "Email is required.";
  if (clean(input.admin_phone).replace(/\D/g, "").length < 10)
    return "Phone number must include at least 10 digits.";
  if (!input.sales_tax_org_acknowledged) {
    return "Confirm that your organization—not Heart & Hustle—is responsible for any sales tax.";
  }
  if (!clean(input.signer_name))
    return "Type your full legal name to sign the Payment Collection Services Agreement.";
  if (!clean(input.signer_title))
    return "Enter your title/role (e.g. Athletic Director, Treasurer).";
  return null;
}

export async function submitPaymentCollectionRequest(
  input: PaymentRequestInput
): Promise<{ ok: true } | { ok: false; error: string }> {
  const validationError = validate(input);
  if (validationError) return { ok: false, error: validationError };

  const admin = createAdminClient();
  const now = new Date().toISOString();
  const h = headers();
  const ip =
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    h.get("x-real-ip")?.trim() ||
    null;
  const userAgent = h.get("user-agent")?.slice(0, 500) ?? null;

  const orgName = clean(input.organization_name);
  const district = clean(input.school_district);
  const state = clean(input.school_state);
  const city = clean(input.school_city);
  const adminEmail = clean(input.admin_email).toLowerCase();

  const emailConflicts = await findPaymentEmailConflicts(adminEmail);
  if (hasBlockingPaymentEmailConflict(emailConflicts)) {
    return { ok: false, error: PAYMENT_ACCOUNT_EMAIL_IN_USE_PUBLIC_MESSAGE };
  }

  const duplicates = await findPaymentEntityDuplicates({
    organizationName: orgName,
    schoolDistrict: district,
    schoolState: state || null,
    schoolCity: city || null,
  });
  if (hasBlockingPaymentDuplicate(duplicates)) {
    return { ok: false, error: PAYMENT_ACCOUNT_DUPLICATE_PUBLIC_MESSAGE };
  }

  const { data: agreement, error: agErr } = await admin
    .from("payment_agreements")
    .insert({
      organization_name: district || orgName,
      school_name: orgName,
      school_state: state || null,
      agreement_version: PAYMENT_COLLECTION_AGREEMENT_DOC_VERSION,
      signer_name: clean(input.signer_name),
      signer_title: clean(input.signer_title) || null,
      signer_email: clean(input.admin_email) || null,
      signed_at: now,
      signed_ip: ip,
      signed_user_agent: userAgent,
    })
    .select("id")
    .single();
  if (agErr || !agreement?.id) {
    return {
      ok: false,
      error: agErr?.message || "Could not create the signed agreement.",
    };
  }

  const street = clean(input.school_street);
  const zip = clean(input.school_zip);
  const adminFull = [clean(input.admin_first_name), clean(input.admin_last_name)]
    .filter(Boolean)
    .join(" ");

  const source =
    input.request_source === "organization_registration"
      ? "organization_registration"
      : "payment_collection";
  const noteParts = [input.notes?.trim() || ""].filter(Boolean);
  if (source === "organization_registration") {
    noteParts.unshift(
      "Source: Organization registration (Main Organizer). Payment Collection Services Agreement signed at intake. Fundraising agreements are separate and signed when a fundraiser is requested."
    );
  } else {
    noteParts.unshift("Source: Payment collection request.");
  }

  const requestInsert = {
    organization_name: orgName,
    school_district: district,
    school_street: street,
    school_city: city,
    school_state: state,
    school_zip: zip,
    school_address: `${street}, ${city}, ${state} ${zip}`,
    program_name:
      clean(input.program_name) ||
      (source === "organization_registration" ? "Organization Account" : null),
    admin_name: adminFull,
    admin_first_name: clean(input.admin_first_name),
    admin_last_name: clean(input.admin_last_name),
    admin_email: clean(input.admin_email),
    admin_phone: clean(input.admin_phone),
    notes: noteParts.length ? noteParts.join("\n\n") : null,
    request_source: source,
    status: "pending",
    payment_agreement_id: agreement.id,
    signer_name: clean(input.signer_name),
    signer_title: clean(input.signer_title) || null,
    sales_tax_org_acknowledged: true,
  };

  let { data: requestRow, error: insertError } = await admin
    .from("payment_requests")
    .insert(requestInsert)
    .select("id")
    .single();

  if (insertError?.message?.includes("request_source")) {
    const withoutSource: Record<string, unknown> = { ...requestInsert };
    delete withoutSource.request_source;
    const retry = await admin
      .from("payment_requests")
      .insert(withoutSource)
      .select("id")
      .single();
    requestRow = retry.data;
    insertError = retry.error;
  }

  if (insertError) {
    await admin.from("payment_agreements").delete().eq("id", agreement.id);
    return { ok: false, error: insertError.message };
  }

  if (requestRow?.id) {
    await admin
      .from("payment_agreements")
      .update({ payment_request_id: requestRow.id })
      .eq("id", agreement.id);

    try {
      await notifySuperAdminOfPaymentIntake({
        kind: source,
        requestId: requestRow.id as string,
        organizationName: orgName,
        district,
        contactName: adminFull,
        title: clean(input.signer_title),
        email: clean(input.admin_email),
        phone: clean(input.admin_phone),
        city,
        state,
        program:
          clean(input.program_name) ||
          (source === "organization_registration"
            ? "Organization Account"
            : null),
        notes: noteParts.length ? noteParts.join("\n\n") : null,
        submittedAt: now,
        signerName: clean(input.signer_name),
      });
    } catch (notifyError) {
      console.error(
        "[superadmin-intake-email] Payment intake SuperAdmin notification failed",
        notifyError
      );
    }
  } else {
    console.error(
      "[superadmin-intake-email] Payment request saved without an id; SuperAdmin email skipped."
    );
  }

  return { ok: true };
}

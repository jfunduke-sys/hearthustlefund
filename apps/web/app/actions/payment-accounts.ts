"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { normalizePaymentSetupCode } from "@heart-and-hustle/shared";
import {
  findPaymentEmailConflicts,
  hasBlockingPaymentEmailConflict,
} from "@/lib/payment-account-duplicates";
import { detachUserFromCancelledPaymentAccounts } from "@/lib/payment-account-membership";

async function requireUser() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");
  return user;
}

export async function getPaymentMembership(userId: string, accountId: string) {
  const admin = createAdminClient();
  const { data } = await admin
    .from("payment_account_members")
    .select("role")
    .eq("payment_account_id", accountId)
    .eq("user_id", userId)
    .maybeSingle();
  return data as { role: "owner" | "co_organizer" } | null;
}

function normalizePaymentCode(raw: string) {
  return normalizePaymentSetupCode(raw);
}

/** Validate PP- code + email before Organizer Portal creates/signs in. */
export async function verifyPaymentSetupCode(
  emailRaw: string,
  codeRaw: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const email = emailRaw.toLowerCase().trim();
  const code = normalizePaymentCode(codeRaw);
  if (!email || !code) {
    return {
      ok: false,
      error: "Enter the email and PP- payment setup code you received.",
    };
  }

  const admin = createAdminClient();
  const { data: row, error } = await admin
    .from("payment_account_codes")
    .select("code, assigned_to_email, used")
    .eq("code", code)
    .maybeSingle();

  if (error || !row) {
    return { ok: false, error: "That payment setup code was not found." };
  }

  const assigned = String(row.assigned_to_email || "")
    .toLowerCase()
    .trim();
  if (!assigned) {
    return {
      ok: false,
      error:
        "This code is not assigned to an email. Contact Heart & Hustle support.",
    };
  }
  if (assigned !== email) {
    return {
      ok: false,
      error:
        "Use the same email Heart & Hustle sent the payment setup code to.",
    };
  }

  if (row.used) {
    const { data: existing } = await admin
      .from("payment_accounts")
      .select("id")
      .eq("code_used", code)
      .maybeSingle();
    if (existing) {
      // Allow re-entry: they'll sign in and we send them to the payments dashboard.
      return { ok: true };
    }
    return {
      ok: false,
      error:
        "This code was already used. Sign in as Returning Organizer, then open Payment Collection from Organizer Home.",
    };
  }

  return { ok: true };
}

export async function activatePaymentAccount(input: {
  code: string;
  programName?: string;
}) {
  const user = await requireUser();
  const email = user.email?.toLowerCase().trim();
  if (!email) throw new Error("Your account has no email.");
  const code = normalizePaymentCode(input.code);
  if (!code) throw new Error("Enter your payment-collection setup code.");

  const admin = createAdminClient();
  const { data: row } = await admin
    .from("payment_account_codes")
    .select("*")
    .eq("code", code)
    .maybeSingle();
  if (!row) throw new Error("That code was not found.");
  const assigned = String(row.assigned_to_email || "").toLowerCase().trim();
  if (assigned !== email) {
    throw new Error(
      "This code is assigned to a different email. Sign in with that address."
    );
  }

  // Idempotent: if this PP code already created an account, reopen it.
  const { data: existing } = await admin
    .from("payment_accounts")
    .select("id, payment_request_id")
    .eq("code_used", code)
    .maybeSingle();
  if (existing) {
    await detachUserFromCancelledPaymentAccounts(user.id);
    const profile = await loadOrganizerProfileFromRequest(
      admin,
      (existing.payment_request_id as string | null) ??
        (row.payment_request_id as string | null) ??
        null
    );
    const { data: mem } = await admin
      .from("payment_account_members")
      .select("id")
      .eq("payment_account_id", existing.id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!mem) {
      await insertOwnerMembership(admin, {
        paymentAccountId: existing.id as string,
        userId: user.id,
        email,
        profile,
      });
    } else {
      await ensureOwnerMembershipProfile(admin, mem.id as string, profile);
    }
    await syncOrganizerAuthMetadata(admin, user.id, profile);
    // Client does a full navigation — do not revalidatePath (RSC digests).
    return { accountId: existing.id as string };
  }

  if (row.used) {
    throw new Error(
      "This code was already used. Sign in as Returning Organizer, then open Payment Collection from Organizer Home."
    );
  }

  const emailConflicts = await findPaymentEmailConflicts(email, {
    excludeRequestId: (row.payment_request_id as string | null) ?? undefined,
  });
  // Block if they already own another live Organization Account.
  const otherLiveAccounts = emailConflicts.filter((c) => c.kind === "account");
  if (hasBlockingPaymentEmailConflict(otherLiveAccounts)) {
    throw new Error(
      "This email already owns an active Organization Account. Close that account before activating another, or sign in to your existing organizer dashboard."
    );
  }

  let organization_name = "Organization";
  let program_name = input.programName?.trim() || "Payments";
  let school_state: string | null = null;
  const payment_request_id: string | null = row.payment_request_id;
  let payment_agreement_id: string | null = null;
  let profile: OrganizerProfile = emptyOrganizerProfile();

  if (row.payment_request_id) {
    const { data: req } = await admin
      .from("payment_requests")
      .select(
        "organization_name, program_name, school_state, payment_agreement_id, admin_first_name, admin_last_name, signer_title"
      )
      .eq("id", row.payment_request_id)
      .maybeSingle();
    if (req) {
      organization_name = req.organization_name;
      program_name = req.program_name || program_name;
      school_state = req.school_state;
      payment_agreement_id = req.payment_agreement_id;
      profile = {
        firstName: String(req.admin_first_name ?? "").trim() || null,
        lastName: String(req.admin_last_name ?? "").trim() || null,
        title: String(req.signer_title ?? "").trim() || null,
      };
    }
  }

  // Drop links to closed orgs so dashboards resolve to this new account.
  await detachUserFromCancelledPaymentAccounts(user.id);

  const { data: account, error } = await admin
    .from("payment_accounts")
    .insert({
      owner_id: user.id,
      code_used: code,
      organization_name,
      program_name,
      school_state,
      status: "active",
      payment_request_id,
      payment_agreement_id,
    })
    .select("id")
    .single();
  if (error || !account) throw new Error(error?.message ?? "Could not activate.");

  await insertOwnerMembership(admin, {
    paymentAccountId: account.id as string,
    userId: user.id,
    email,
    profile,
  });
  await syncOrganizerAuthMetadata(admin, user.id, profile);

  await admin
    .from("payment_account_codes")
    .update({
      used: true,
      used_at: new Date().toISOString(),
      used_by: user.id,
    })
    .eq("id", row.id);

  // Client uses window.location.assign("/org/payments") — skip revalidatePath.
  // Revalidating here re-renders RSC routes inside the action and surfaces as
  // opaque "Server Components render" digests in production.
  return { accountId: account.id as string };
}

type OrganizerProfile = {
  firstName: string | null;
  lastName: string | null;
  title: string | null;
};

function emptyOrganizerProfile(): OrganizerProfile {
  return { firstName: null, lastName: null, title: null };
}

async function loadOrganizerProfileFromRequest(
  admin: ReturnType<typeof createAdminClient>,
  paymentRequestId: string | null
): Promise<OrganizerProfile> {
  if (!paymentRequestId) return emptyOrganizerProfile();
  const { data: req } = await admin
    .from("payment_requests")
    .select("admin_first_name, admin_last_name, signer_title")
    .eq("id", paymentRequestId)
    .maybeSingle();
  if (!req) return emptyOrganizerProfile();
  return {
    firstName: String(req.admin_first_name ?? "").trim() || null,
    lastName: String(req.admin_last_name ?? "").trim() || null,
    title: String(req.signer_title ?? "").trim() || null,
  };
}

async function insertOwnerMembership(
  admin: ReturnType<typeof createAdminClient>,
  input: {
    paymentAccountId: string;
    userId: string;
    email: string;
    profile: OrganizerProfile;
  }
) {
  const base = {
    payment_account_id: input.paymentAccountId,
    user_id: input.userId,
    email: input.email,
    role: "owner" as const,
  };
  const withNames = await admin.from("payment_account_members").insert({
    ...base,
    first_name: input.profile.firstName,
    last_name: input.profile.lastName,
    title: input.profile.title,
  });
  if (
    withNames.error &&
    (withNames.error.message.includes("first_name") ||
      withNames.error.message.includes("last_name") ||
      withNames.error.message.includes("title"))
  ) {
    const { error } = await admin.from("payment_account_members").insert(base);
    if (error) throw new Error(error.message);
    return;
  }
  if (withNames.error) throw new Error(withNames.error.message);
}

async function ensureOwnerMembershipProfile(
  admin: ReturnType<typeof createAdminClient>,
  memberId: string,
  profile: OrganizerProfile
) {
  if (!profile.firstName && !profile.lastName && !profile.title) return;
  const { error } = await admin
    .from("payment_account_members")
    .update({
      first_name: profile.firstName,
      last_name: profile.lastName,
      title: profile.title,
    })
    .eq("id", memberId);
  if (
    error &&
    (error.message.includes("first_name") ||
      error.message.includes("last_name") ||
      error.message.includes("title"))
  ) {
    return;
  }
  if (error) throw new Error(error.message);
}

async function syncOrganizerAuthMetadata(
  admin: ReturnType<typeof createAdminClient>,
  userId: string,
  profile: OrganizerProfile
) {
  const fullName = [profile.firstName, profile.lastName]
    .filter(Boolean)
    .join(" ");
  if (!fullName && !profile.title) return;
  try {
    await admin.auth.admin.updateUserById(userId, {
      user_metadata: {
        ...(fullName ? { full_name: fullName, name: fullName } : {}),
        ...(profile.firstName ? { first_name: profile.firstName } : {}),
        ...(profile.lastName ? { last_name: profile.lastName } : {}),
        ...(profile.title ? { title: profile.title } : {}),
      },
    });
  } catch {
    // Non-fatal: dashboard can still resolve from payment_account_members / request.
  }
}

export type PaymentInvitePreview =
  | {
      ok: true;
      kind: "campaign" | "account";
      email: string;
      campaignId: string | null;
      campaignTitle: string | null;
      organizationName: string | null;
      programName: string | null;
    }
  | { ok: false; error: string };

/** Public: load invite details for the join page (no auth required). */
export async function getPaymentInvitePreview(
  tokenRaw: string
): Promise<PaymentInvitePreview> {
  const token = String(tokenRaw || "").trim();
  if (!token) return { ok: false, error: "Invite link is missing." };

  const admin = createAdminClient();
  const { data: campaignInvite } = await admin
    .from("payment_campaign_invites")
    .select(
      "email, accepted_at, expires_at, payment_campaign_id, payment_account_id"
    )
    .eq("token", token)
    .maybeSingle();

  if (campaignInvite) {
    if (campaignInvite.accepted_at) {
      return { ok: false, error: "This invite was already used." };
    }
    if (new Date(campaignInvite.expires_at).getTime() < Date.now()) {
      return { ok: false, error: "This invite has expired." };
    }
    const [{ data: campaign }, { data: account }] = await Promise.all([
      admin
        .from("payment_campaigns")
        .select("id, title")
        .eq("id", campaignInvite.payment_campaign_id)
        .maybeSingle(),
      admin
        .from("payment_accounts")
        .select("organization_name, program_name")
        .eq("id", campaignInvite.payment_account_id)
        .maybeSingle(),
    ]);
    return {
      ok: true,
      kind: "campaign",
      email: String(campaignInvite.email || "")
        .toLowerCase()
        .trim(),
      campaignId: (campaign?.id as string | undefined) ?? null,
      campaignTitle: (campaign?.title as string | null | undefined) ?? null,
      organizationName:
        (account?.organization_name as string | null | undefined) ?? null,
      programName: (account?.program_name as string | null | undefined) ?? null,
    };
  }

  const { data: accountInvite } = await admin
    .from("payment_account_invites")
    .select("email, accepted_at, expires_at, payment_account_id")
    .eq("token", token)
    .maybeSingle();

  if (!accountInvite) {
    return { ok: false, error: "Invite not found." };
  }
  if (accountInvite.accepted_at) {
    return { ok: false, error: "This invite was already used." };
  }
  if (new Date(accountInvite.expires_at).getTime() < Date.now()) {
    return { ok: false, error: "This invite has expired." };
  }
  const { data: account } = await admin
    .from("payment_accounts")
    .select("organization_name, program_name")
    .eq("id", accountInvite.payment_account_id)
    .maybeSingle();

  return {
    ok: true,
    kind: "account",
    email: String(accountInvite.email || "")
      .toLowerCase()
      .trim(),
    campaignId: null,
    campaignTitle: null,
    organizationName:
      (account?.organization_name as string | null | undefined) ?? null,
    programName: (account?.program_name as string | null | undefined) ?? null,
  };
}

export async function invitePaymentCoOrganizer(input: {
  paymentAccountId: string;
  email: string;
}) {
  const user = await requireUser();
  const membership = await getPaymentMembership(user.id, input.paymentAccountId);
  if (membership?.role !== "owner") {
    throw new Error("Only the account admin can invite co-organizers.");
  }
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Enter a valid email.");
  }
  const admin = createAdminClient();
  const { data: invite, error } = await admin
    .from("payment_account_invites")
    .insert({
      payment_account_id: input.paymentAccountId,
      email,
      role: "co_organizer",
      invited_by: user.id,
    })
    .select("token")
    .single();
  if (error || !invite) throw new Error(error?.message ?? "Could not invite.");
  revalidatePath("/org/payments");
  return { token: invite.token as string };
}

export async function acceptPaymentInvite(input: {
  token: string;
  firstName: string;
  lastName: string;
}) {
  const user = await requireUser();
  const email = user.email?.toLowerCase().trim();
  if (!email) throw new Error("Your account has no email.");

  const firstName = input.firstName.trim();
  const lastName = input.lastName.trim();
  if (!firstName) throw new Error("Enter your first name.");
  if (!lastName) throw new Error("Enter your last name.");
  if (firstName.length > 80 || lastName.length > 80) {
    throw new Error("Name is too long.");
  }

  const admin = createAdminClient();
  const fullName = `${firstName} ${lastName}`.trim();

  // Prefer campaign-scoped invites (new model).
  const { data: campaignInvite } = await admin
    .from("payment_campaign_invites")
    .select("*")
    .eq("token", input.token)
    .maybeSingle();

  if (campaignInvite) {
    if (campaignInvite.accepted_at) {
      throw new Error("This invite was already used.");
    }
    if (new Date(campaignInvite.expires_at).getTime() < Date.now()) {
      throw new Error("This invite has expired.");
    }
    if (String(campaignInvite.email).toLowerCase().trim() !== email) {
      throw new Error("Sign in with the email this invite was sent to.");
    }

    const { data: existingAcct } = await admin
      .from("payment_account_members")
      .select("id")
      .eq("payment_account_id", campaignInvite.payment_account_id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!existingAcct) {
      const { error } = await admin.from("payment_account_members").insert({
        payment_account_id: campaignInvite.payment_account_id,
        user_id: user.id,
        email,
        role: "co_organizer",
      });
      if (error) throw new Error(error.message);
    }

    const { data: existingCamp } = await admin
      .from("payment_campaign_members")
      .select("id")
      .eq("payment_campaign_id", campaignInvite.payment_campaign_id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!existingCamp) {
      const withNames = await admin.from("payment_campaign_members").insert({
        payment_campaign_id: campaignInvite.payment_campaign_id,
        payment_account_id: campaignInvite.payment_account_id,
        user_id: user.id,
        email,
        first_name: firstName,
        last_name: lastName,
      });
      if (withNames.error) {
        if (
          withNames.error.message.includes("first_name") ||
          withNames.error.message.includes("last_name")
        ) {
          throw new Error(
            "Co-Organizer name columns are missing. Run the payment campaign member names migration in Supabase."
          );
        }
        throw new Error(withNames.error.message);
      }
    } else {
      const { error: nameErr } = await admin
        .from("payment_campaign_members")
        .update({ first_name: firstName, last_name: lastName, email })
        .eq("id", existingCamp.id);
      if (nameErr) {
        if (
          nameErr.message.includes("first_name") ||
          nameErr.message.includes("last_name")
        ) {
          throw new Error(
            "Co-Organizer name columns are missing. Run the payment campaign member names migration in Supabase."
          );
        }
        throw new Error(nameErr.message);
      }
    }

    await admin
      .from("payment_campaign_invites")
      .update({ accepted_at: new Date().toISOString() })
      .eq("id", campaignInvite.id);

    // Best-effort: keep auth display name in sync for campaign detail views.
    try {
      await admin.auth.admin.updateUserById(user.id, {
        user_metadata: { full_name: fullName, first_name: firstName, last_name: lastName },
      });
    } catch {
      /* ignore */
    }

    // Client navigates/refreshes after accept — avoid nested revalidate digests.
    return {
      accountId: campaignInvite.payment_account_id as string,
      campaignId: campaignInvite.payment_campaign_id as string,
    };
  }

  // Legacy account-wide invites.
  const { data: invite } = await admin
    .from("payment_account_invites")
    .select("*")
    .eq("token", input.token)
    .maybeSingle();
  if (!invite) throw new Error("Invite not found.");
  if (invite.accepted_at) throw new Error("This invite was already used.");
  if (new Date(invite.expires_at).getTime() < Date.now()) {
    throw new Error("This invite has expired.");
  }
  if (String(invite.email).toLowerCase().trim() !== email) {
    throw new Error("Sign in with the email this invite was sent to.");
  }

  const { data: existing } = await admin
    .from("payment_account_members")
    .select("id")
    .eq("payment_account_id", invite.payment_account_id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!existing) {
    const { error } = await admin.from("payment_account_members").insert({
      payment_account_id: invite.payment_account_id,
      user_id: user.id,
      email,
      role: "co_organizer",
    });
    if (error) throw new Error(error.message);
  }
  await admin
    .from("payment_account_invites")
    .update({ accepted_at: new Date().toISOString() })
    .eq("id", invite.id);

  try {
    await admin.auth.admin.updateUserById(user.id, {
      user_metadata: { full_name: fullName, first_name: firstName, last_name: lastName },
    });
  } catch {
    /* ignore */
  }

  return { accountId: invite.payment_account_id as string };
}

const LOGO_URL_MAX = 2048;

/** Set or clear the organization logo on a payment account (owner only). */
export async function setPaymentAccountOrganizationLogo(input: {
  paymentAccountId: string;
  logoUrl: string | null;
}) {
  const user = await requireUser();
  const membership = await getPaymentMembership(user.id, input.paymentAccountId);
  if (!membership || membership.role !== "owner") {
    throw new Error("Only the account admin can update the organization logo.");
  }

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
    .from("payment_accounts")
    .update({ organization_logo_url: logoUrl })
    .eq("id", input.paymentAccountId);
  if (error) {
    if (error.message.includes("organization_logo_url")) {
      throw new Error(
        "Organization logo column is missing. Run the payment account organization logo migration in Supabase."
      );
    }
    throw new Error(error.message);
  }
  // Client calls router.refresh() after save — avoid nested revalidatePath digests.
}

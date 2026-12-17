import {
  isFundraiserOpenForParticipantAccess,
  PARTICIPANT_CAMPAIGN_ENDED_MESSAGE,
} from "@heart-and-hustle/shared";
import { isCoachAccount } from "./coach-account";
import { fetchPaymentMemberships } from "./payment-campaign";
import { supabase } from "./supabase";

export { PARTICIPANT_CAMPAIGN_ENDED_MESSAGE };

export type ParticipantAccessResult =
  | { allowed: true; mode: "fundraising" | "payments" | "both" }
  | { allowed: false; reason: "ended" | "no_participant" };

/**
 * Whether a signed-in user may use participant app routes.
 * Allows fundraising athletes and/or payment-campaign participants.
 */
export async function getParticipantCampaignAccess(
  userId: string
): Promise<ParticipantAccessResult> {
  const { data: athletes, error } = await supabase
    .from("athletes")
    .select("id, fundraiser_id")
    .eq("user_id", userId);

  let fundraisingOpen = false;
  if (!error && athletes?.length) {
    const fundraiserIds = Array.from(
      new Set(athletes.map((a) => a.fundraiser_id as string).filter(Boolean))
    );
    if (fundraiserIds.length > 0) {
      const { data: fundraisers } = await supabase
        .from("fundraisers")
        .select("id, status, start_date, end_date")
        .in("id", fundraiserIds);
      fundraisingOpen = Boolean(
        fundraisers?.some((fr) => isFundraiserOpenForParticipantAccess(fr))
      );
    }
  }

  let hasPayments = false;
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token) {
      const memberships = await fetchPaymentMemberships(session.access_token);
      hasPayments = memberships.length > 0;
    }
  } catch {
    /* API may be down or migration pending — don't block fundraising. */
  }

  if (fundraisingOpen && hasPayments) {
    return { allowed: true, mode: "both" };
  }
  if (fundraisingOpen) return { allowed: true, mode: "fundraising" };
  if (hasPayments) return { allowed: true, mode: "payments" };

  if (athletes?.length && !fundraisingOpen) {
    return { allowed: false, reason: "ended" };
  }
  return { allowed: false, reason: "no_participant" };
}

/**
 * After password sign-in: organizers proceed; participants need an open
 * fundraiser or at least one payment-campaign membership.
 */
export async function assertPostSignInAccess(userId: string): Promise<{
  ok: boolean;
  href: "/(coach)/dashboard" | "/(tabs)/dashboard" | "/(tabs)/payments";
  error?: string;
}> {
  const coach = await isCoachAccount(userId);
  if (coach) {
    return { ok: true, href: "/(coach)/dashboard" };
  }

  const access = await getParticipantCampaignAccess(userId);
  if (access.allowed) {
    if (access.mode === "payments") {
      return { ok: true, href: "/(tabs)/payments" };
    }
    return { ok: true, href: "/(tabs)/dashboard" };
  }

  await supabase.auth.signOut({ scope: "local" });
  return {
    ok: false,
    href: "/(tabs)/dashboard",
    error:
      access.reason === "no_participant"
        ? "No active participant profile found for this account. Join with your team or payment campaign code, or use Organizer Login if you run a campaign."
        : PARTICIPANT_CAMPAIGN_ENDED_MESSAGE,
  };
}

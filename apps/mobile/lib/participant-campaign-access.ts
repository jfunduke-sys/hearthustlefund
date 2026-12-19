import {
  isFundraiserOpenForParticipantAccess,
  PARTICIPANT_CAMPAIGN_ENDED_MESSAGE,
} from "@heart-and-hustle/shared";
import { isCoachAccount } from "./coach-account";
import {
  fetchPaymentMemberships,
  isEventMembership,
} from "./payment-campaign";
import { supabase } from "./supabase";

export { PARTICIPANT_CAMPAIGN_ENDED_MESSAGE };

export type ParticipantAccessResult =
  | {
      allowed: true;
      mode: "fundraising" | "payments" | "both";
      hasFundraising: boolean;
      hasPayments: boolean;
      hasEvents: boolean;
    }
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
  let hasEvents = false;
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token) {
      const memberships = await fetchPaymentMemberships(session.access_token);
      hasEvents = memberships.some(isEventMembership);
      hasPayments = memberships.some((m) => !isEventMembership(m));
    }
  } catch {
    /* API may be down or migration pending — don't block fundraising. */
  }

  const hasCampaign = hasPayments || hasEvents;
  if (fundraisingOpen || hasCampaign) {
    return {
      allowed: true,
      mode:
        fundraisingOpen && hasCampaign
          ? "both"
          : hasCampaign
            ? "payments"
            : "fundraising",
      hasFundraising: fundraisingOpen,
      hasPayments,
      hasEvents,
    };
  }

  if (athletes?.length && !fundraisingOpen) {
    return { allowed: false, reason: "ended" };
  }
  return { allowed: false, reason: "no_participant" };
}

export type PostAuthHref =
  | "/(coach)/dashboard"
  | "/(tabs)/dashboard"
  | "/(tabs)/payments"
  | "/(tabs)/events";

/**
 * After sign-in: organizers proceed; participants need an open
 * fundraiser or at least one payment-campaign membership.
 */
export async function assertPostSignInAccess(userId: string): Promise<{
  ok: boolean;
  href: PostAuthHref;
  error?: string;
}> {
  const coach = await isCoachAccount(userId);
  if (coach) {
    return { ok: true, href: "/(coach)/dashboard" };
  }

  const access = await getParticipantCampaignAccess(userId);
  if (access.allowed) {
    if (access.hasEvents && !access.hasFundraising && !access.hasPayments) {
      return { ok: true, href: "/(tabs)/events" };
    }
    if (access.hasPayments && !access.hasFundraising) {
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

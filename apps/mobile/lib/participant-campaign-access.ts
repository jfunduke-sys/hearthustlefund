import {
  isFundraiserVisibleToParticipant,
  PARTICIPANT_CAMPAIGN_ENDED_MESSAGE,
} from "@heart-and-hustle/shared";
import { isCoachAccount } from "./coach-account";
import {
  fetchPaymentMemberships,
  isEventMembership,
} from "./payment-campaign";
import { supabase } from "./supabase";

export { PARTICIPANT_CAMPAIGN_ENDED_MESSAGE };

export type ParticipantAccessResult = {
  allowed: true;
  mode: "fundraising" | "payments" | "both" | "home";
  hasFundraising: boolean;
  hasPayments: boolean;
  hasEvents: boolean;
};

/**
 * Signed-in participants always reach Home. Membership flags only describe
 * what they currently have; empty sections still open.
 */
export async function getParticipantCampaignAccess(
  userId: string
): Promise<ParticipantAccessResult> {
  const { data: athletes } = await supabase
    .from("athletes")
    .select("id, fundraiser_id")
    .eq("user_id", userId);

  let fundraisingOpen = false;
  if (athletes?.length) {
    const fundraiserIds = Array.from(
      new Set(athletes.map((a) => a.fundraiser_id as string).filter(Boolean))
    );
    if (fundraiserIds.length > 0) {
      const { data: fundraisers } = await supabase
        .from("fundraisers")
        .select("id, status, start_date, end_date, closed_at")
        .in("id", fundraiserIds);
      fundraisingOpen = Boolean(
        fundraisers?.some((fr) =>
          isFundraiserVisibleToParticipant({
            status: fr.status as string,
            endDate: (fr.end_date as string | null) ?? null,
            closedAt: (fr.closed_at as string | null) ?? null,
          })
        )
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
    /* Keep Home available if memberships cannot load. */
  }

  const hasCampaign = hasPayments || hasEvents;
  return {
    allowed: true,
    mode:
      fundraisingOpen && hasCampaign
        ? "both"
        : hasCampaign
          ? "payments"
          : fundraisingOpen
            ? "fundraising"
            : "home",
    hasFundraising: fundraisingOpen,
    hasPayments,
    hasEvents,
  };
}

export type PostAuthHref = "/(coach)/dashboard" | "/(tabs)/home";

/**
 * After sign-in: organizers proceed; participants land on Home.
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
  return { ok: true, href: "/(tabs)/home" };
}

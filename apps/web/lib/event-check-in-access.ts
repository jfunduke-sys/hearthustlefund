import { createAdminClient } from "@/lib/supabase/admin";
import { listLivePaymentMemberships } from "@/lib/payment-account-membership";
import { paymentCampaignKind } from "@heart-and-hustle/shared";

export type EventCheckInAccess = {
  userId: string;
  campaignId: string;
  paymentAccountId: string;
  campaignTitle: string;
  organizationName: string;
  programName: string;
  role: "owner" | "co_organizer";
};

export async function requireEventCheckInAccess(input: {
  userId: string;
  campaignId: string;
}): Promise<EventCheckInAccess> {
  const admin = createAdminClient();
  const { data: campaign, error } = await admin
    .from("payment_campaigns")
    .select("id, title, kind, payment_account_id")
    .eq("id", input.campaignId)
    .maybeSingle();
  if (error?.message?.includes("kind")) {
    throw new Error(
      "Event campaigns are not set up yet. Run the event ticketing migration in Supabase."
    );
  }
  if (!campaign) throw new Error("Event not found.");
  if (paymentCampaignKind(campaign.kind) !== "event") {
    throw new Error("Check-in is only available on events.");
  }

  const memberships = await listLivePaymentMemberships(input.userId);
  const membership = memberships.find(
    (m) => m.paymentAccountId === campaign.payment_account_id
  );
  if (!membership) throw new Error("You do not have access to this event.");

  if (membership.role !== "owner") {
    const { data: campMem } = await admin
      .from("payment_campaign_members")
      .select("id")
      .eq("payment_campaign_id", input.campaignId)
      .eq("payment_account_id", campaign.payment_account_id)
      .eq("user_id", input.userId)
      .maybeSingle();
    if (!campMem) throw new Error("You do not have access to this event.");
  }

  return {
    userId: input.userId,
    campaignId: campaign.id as string,
    paymentAccountId: campaign.payment_account_id as string,
    campaignTitle: (campaign.title as string) || "Event",
    organizationName: membership.organizationName,
    programName: membership.programName,
    role: membership.role,
  };
}

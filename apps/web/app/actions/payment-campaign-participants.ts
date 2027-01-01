"use server";

import * as join from "@/lib/join-payment-campaign";

export type JoinPaymentCampaignResult = join.JoinPaymentCampaignResult;

/**
 * Public web join. Anyone can call this action, so it never accepts a user id.
 * Signed-in joins go through the authenticated API routes.
 */
export async function joinPaymentCampaignAndCreatePayLink(input: {
  joinCode: string;
  studentName: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  billKind?: "team_dues" | "event_ticket";
}): Promise<JoinPaymentCampaignResult> {
  return join.joinPaymentCampaignAndCreatePayLink({
    joinCode: input.joinCode,
    studentName: input.studentName,
    firstName: input.firstName,
    lastName: input.lastName,
    email: input.email,
    phone: input.phone,
    billKind: input.billKind,
    userId: null,
  });
}

export async function lookupPaymentCampaignByJoinCode(joinCode: string) {
  return join.lookupPaymentCampaignByJoinCode(joinCode);
}

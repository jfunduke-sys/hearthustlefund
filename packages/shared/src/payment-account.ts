export const PAYMENT_COLLECTION_AGREEMENT_ESIGN_CONSENT =
  "By typing my full legal name and checking this box, I agree this is my electronic signature; I am authorized to sign this Payment Collection Services Agreement on behalf of my organization; this is not a charitable fundraising agreement; and my electronic signature is as legally binding as a handwritten one under the U.S. E-SIGN Act and applicable law.";

export type PaymentAccountMemberRole = "owner" | "co_organizer";

export const PAYMENT_ACCOUNT_ROLE_LABEL: Record<PaymentAccountMemberRole, string> = {
  owner: "Account admin",
  co_organizer: "Co-organizer",
};

export type PaymentCampaignStatus = "open" | "closed";

export type PaymentCampaignBalance = {
  /** Lifetime org allocation collected for this campaign (all payments). */
  campaignTotal: number;
  /** Sum of successful Connect payouts. */
  totalPaidOut: number;
  /** campaignTotal − totalPaidOut (available to payout). */
  netBalance: number;
  lastPayoutAmount: number | null;
  lastPayoutAt: string | null;
};

export function computePaymentCampaignBalance(input: {
  collectedAmounts: number[];
  paidOutAmounts: number[];
  lastPayoutAmount?: number | null;
  lastPayoutAt?: string | null;
}): PaymentCampaignBalance {
  const campaignTotal = roundMoney(
    input.collectedAmounts.reduce((s, n) => s + Number(n || 0), 0)
  );
  const totalPaidOut = roundMoney(
    input.paidOutAmounts.reduce((s, n) => s + Number(n || 0), 0)
  );
  return {
    campaignTotal,
    totalPaidOut,
    netBalance: roundMoney(campaignTotal - totalPaidOut),
    lastPayoutAmount:
      input.lastPayoutAmount != null ? Number(input.lastPayoutAmount) : null,
    lastPayoutAt: input.lastPayoutAt ?? null,
  };
}

function roundMoney(n: number) {
  return Math.round(n * 100) / 100;
}

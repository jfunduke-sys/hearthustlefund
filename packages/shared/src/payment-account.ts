import {
  calendarDateInTimeZone,
  CAMPAIGN_CALENDAR_TIME_ZONE,
  type CampaignWindowPhase,
} from "./campaign-window";
import { getEventDisplayStatus } from "./event-status";

export const PAYMENT_COLLECTION_AGREEMENT_ESIGN_CONSENT =
  "By typing my full legal name and checking this box, I agree this is my electronic signature; I am authorized to sign this Payment Collection Services Agreement on behalf of my organization; this is not a charitable fundraising agreement; and my electronic signature is as legally binding as a handwritten one under the U.S. E-SIGN Act and applicable law.";

export type PaymentAccountMemberRole = "owner" | "co_organizer";

export const PAYMENT_ACCOUNT_ROLE_LABEL: Record<PaymentAccountMemberRole, string> = {
  owner: "Account admin",
  co_organizer: "Co-organizer",
};

export type PaymentCampaignStatus = "open" | "closed";

/**
 * Optional payment campaign dates (America/Chicago calendar days).
 * - start: open from that date (effectively 12:01am Central)
 * - end: open through that date (effectively 11:59pm Central); after → should auto-close
 */
export function getPaymentCampaignWindowPhase(
  startDateStr: string | null | undefined,
  endDateStr: string | null | undefined,
  now: Date = new Date(),
  timeZone: string = CAMPAIGN_CALENDAR_TIME_ZONE
): CampaignWindowPhase {
  const today = calendarDateInTimeZone(now, timeZone);
  const start = startDateStr?.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
  const end = endDateStr?.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
  if (start && today < start) return "before_start";
  if (end && today > end) return "after_end";
  return "active";
}

export function paymentCampaignShouldAutoClose(
  status: PaymentCampaignStatus | string,
  endDateStr: string | null | undefined,
  now?: Date
): boolean {
  if (status !== "open") return false;
  return (
    getPaymentCampaignWindowPhase(null, endDateStr, now) === "after_end"
  );
}

export function paymentCampaignAcceptsNewPayments(input: {
  status: PaymentCampaignStatus | string;
  startDate?: string | null;
  endDate?: string | null;
  kind?: string | null;
  eventDate?: string | null;
  eventStartTime?: string | null;
  eventFinishTime?: string | null;
  now?: Date;
}): boolean {
  if (input.status !== "open") return false;
  if (String(input.kind ?? "").toLowerCase() === "event") {
    return (
      getEventDisplayStatus({
        status: input.status,
        eventDate: input.eventDate,
        eventStartTime: input.eventStartTime,
        eventFinishTime: input.eventFinishTime,
        now: input.now,
      }) !== "closed"
    );
  }
  return (
    getPaymentCampaignWindowPhase(
      input.startDate,
      input.endDate,
      input.now
    ) === "active"
  );
}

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

/**
 * Organizer may refund a campaign payment only while its amount is still
 * covered by unsettled net (not reserved by pending/paid payouts).
 */
export function canRefundProgramPayment(input: {
  amount: number;
  netBalance: number;
  alreadyRefunded?: boolean;
}): boolean {
  if (input.alreadyRefunded) return false;
  const amount = Number(input.amount) || 0;
  const net = Number(input.netBalance) || 0;
  if (amount <= 0) return false;
  return amount <= net + 0.001;
}

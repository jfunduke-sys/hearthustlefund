import { MIN_DONATION_DOLLARS } from "@/lib/brand";
import { paymentCampaignKind, type PaymentCampaignKind } from "@heart-and-hustle/shared";

export function isFreeEventAmount(
  kind: unknown,
  amountDue: unknown
): boolean {
  return paymentCampaignKind(kind) === "event" && Number(amountDue) === 0;
}

export function parseCampaignAmountDue(
  kind: PaymentCampaignKind,
  raw: unknown,
  freeEvent = false
): number {
  if (kind === "event" && freeEvent) return 0;
  const amount = Number(raw);
  if (kind === "event" && amount === 0) return 0;
  if (!Number.isFinite(amount) || amount < MIN_DONATION_DOLLARS) {
    throw new Error(
      kind === "event"
        ? `Enter a ticket price of at least $${MIN_DONATION_DOLLARS}, or turn on Free Event.`
        : `Enter the amount due per participant (at least $${MIN_DONATION_DOLLARS}).`
    );
  }
  return Math.round(amount * 100) / 100;
}

export function campaignAmountAllowsJoin(
  kind: unknown,
  amountDue: unknown
): boolean {
  const amount = Number(amountDue);
  if (isFreeEventAmount(kind, amountDue) || (paymentCampaignKind(kind) === "event" && amount === 0)) {
    return true;
  }
  return Number.isFinite(amount) && amount >= MIN_DONATION_DOLLARS;
}

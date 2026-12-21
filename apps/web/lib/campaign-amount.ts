import { MIN_DONATION_DOLLARS } from "@/lib/brand";
import { paymentCampaignKind, type PaymentCampaignKind } from "@heart-and-hustle/shared";

function explicitAmount(raw: unknown): number | null {
  if (raw == null) return null;
  if (typeof raw === "string" && raw.trim() === "") return null;
  const amount = Number(raw);
  return Number.isFinite(amount) ? amount : null;
}

export function isFreeEventAmount(
  kind: unknown,
  amountDue: unknown
): boolean {
  const amount = explicitAmount(amountDue);
  return paymentCampaignKind(kind) === "event" && amount === 0;
}

export function parseCampaignAmountDue(
  kind: PaymentCampaignKind,
  raw: unknown,
  freeEvent = false
): number {
  if (kind === "event" && freeEvent) return 0;
  const amount = explicitAmount(raw);
  if (kind === "event" && amount === 0) return 0;
  if (amount == null || amount < MIN_DONATION_DOLLARS) {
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
  const amount = explicitAmount(amountDue);
  if (isFreeEventAmount(kind, amountDue)) {
    return true;
  }
  return amount != null && amount >= MIN_DONATION_DOLLARS;
}

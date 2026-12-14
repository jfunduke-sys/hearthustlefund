/**
 * Dual payout options: check (no electronic fee) vs Stripe Connect (fee withheld).
 * Fee is passed through to the payee by transferring less than the gross balance.
 */

import { roundMoney } from "./fee-model";

export type PayoutMethod = "check" | "connect";

/** Stripe Connect-style volume fee we withhold from Connect payouts. */
export const ELECTRONIC_TRANSFER_FEE_RATE = 0.0025;
export const ELECTRONIC_TRANSFER_FEE_FIXED_DOLLARS = 0.25;

export const CHECK_PAYOUT_TIMING = "2–3 business days";
export const CONNECT_PAYOUT_TIMING = "Usually 1–2 business days to your bank";

export type PayoutOptionQuote = {
  method: PayoutMethod;
  /** Gross amount leaving the campaign / fundraiser balance. */
  grossAmount: number;
  /** Fee withheld (0 for check). */
  feeAmount: number;
  /** Amount the org actually receives. */
  netAmount: number;
  timingLabel: string;
  feeLabel: string;
};

export type PayoutOptionsQuote = {
  grossAmount: number;
  check: PayoutOptionQuote;
  connect: PayoutOptionQuote;
};

/** Electronic transfer fee deducted from Connect payouts only. */
export function electronicTransferFeeDollars(grossAmount: number): number {
  const gross = roundMoney(Number(grossAmount) || 0);
  if (gross <= 0) return 0;
  const fee = roundMoney(
    gross * ELECTRONIC_TRANSFER_FEE_RATE + ELECTRONIC_TRANSFER_FEE_FIXED_DOLLARS
  );
  // Never withhold more than the payout itself.
  return Math.min(fee, gross);
}

export function computePayoutOptions(grossAmount: number): PayoutOptionsQuote {
  const gross = roundMoney(Math.max(0, Number(grossAmount) || 0));
  const connectFee = electronicTransferFeeDollars(gross);
  const connectNet = roundMoney(Math.max(0, gross - connectFee));

  return {
    grossAmount: gross,
    check: {
      method: "check",
      grossAmount: gross,
      feeAmount: 0,
      netAmount: gross,
      timingLabel: CHECK_PAYOUT_TIMING,
      feeLabel: "No electronic transfer fee",
    },
    connect: {
      method: "connect",
      grossAmount: gross,
      feeAmount: connectFee,
      netAmount: connectNet,
      timingLabel: CONNECT_PAYOUT_TIMING,
      feeLabel:
        connectFee > 0
          ? `Electronic transfer fee $${connectFee.toFixed(2)}`
          : "No electronic transfer fee",
    },
  };
}

export function isPayoutMethod(v: unknown): v is PayoutMethod {
  return v === "check" || v === "connect";
}

export function formatPayoutMethodLabel(method: PayoutMethod): string {
  return method === "check" ? "Check" : "Stripe Connect";
}

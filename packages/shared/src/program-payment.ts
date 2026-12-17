import {
  CARD_EPF_FIXED_DOLLARS,
  CARD_EPF_RATE,
  computeKeep100Checkout,
  type CheckoutPaymentMethod,
  type FeePaymentMode,
  type Keep100CheckoutBreakdown,
} from "./fee-model";

/** Second product: not charitable donations. Never use donation receipts or 100% copy. */
export const HH_PRODUCT_PROGRAM_PAYMENT = "program_payment" as const;

export type ProgramBillKind =
  | "payment_request"
  | "invoice"
  | "team_dues"
  | "event_ticket";

export type ProgramBillStatus =
  | "draft"
  | "open"
  | "viewed"
  | "partially_paid"
  | "paid"
  | "overdue"
  | "cancelled"
  | "refunded";

export const PROGRAM_BILL_KIND_LABEL: Record<ProgramBillKind, string> = {
  payment_request: "Payment request",
  invoice: "Invoice",
  team_dues: "Team dues",
  event_ticket: "Event ticket",
};

/** Neutral policy text (agreements, payer notices). */
export const SALES_TAX_ORG_RESPONSIBILITY =
  "Heart & Hustle does not calculate, collect, or remit sales tax on payments collected through the platform. The organization is solely responsible for determining whether sales tax applies and, if required, collecting, reporting, and remitting applicable taxes to the appropriate tax authorities.";

/** Checkbox heading on organizer acknowledgment UI. */
export const SALES_TAX_ORG_ACKNOWLEDGMENT_HEADING =
  "Required – Sales Tax Responsibility";

/** Checkbox body: organizer must check before creating pay links / requesting payments. */
export const SALES_TAX_ORG_ACKNOWLEDGMENT =
  "I understand and agree that Heart & Hustle does not calculate, collect, or remit sales tax on payments collected through the platform. My organization is solely responsible for determining whether sales tax applies and, if required, collecting, reporting, and remitting applicable taxes to the appropriate tax authorities.";

export type ProgramCheckoutBreakdown = Keep100CheckoutBreakdown;

/**
 * Same Electronic Payment Fee as fundraising checkout (card 3.9% + $0.30, ACH 1%).
 * Heart & Hustle Support is never added on program payments.
 */
export function computeProgramPaymentCheckout(input: {
  statedAmount: number;
  feeMode: FeePaymentMode;
  paymentMethod: CheckoutPaymentMethod;
}): ProgramCheckoutBreakdown {
  return computeKeep100Checkout({
    statedDonation: input.statedAmount,
    feeMode: input.feeMode,
    paymentMethod: input.paymentMethod,
    hhSupportDollars: 0,
  });
}

export function programPaymentCardFeeDescription(): string {
  const pct = (CARD_EPF_RATE * 100).toFixed(1);
  return `${pct}% + $${CARD_EPF_FIXED_DOLLARS.toFixed(2)} Electronic Payment Fee (card)`;
}

export function formatProgramBillStatus(status: ProgramBillStatus): string {
  return status.replace(/_/g, " ");
}

export type PayoutDestination = "platform_manual" | "stripe_connect";

export const DEFAULT_PAYOUT_DESTINATION: PayoutDestination = "platform_manual";

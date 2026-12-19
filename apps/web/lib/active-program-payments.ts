export type ProgramPaymentAmountRow = {
  amount: number | string | null;
  refunded_at?: string | null;
  payment_campaign_id?: string | null;
  bill_id?: string | null;
};

export function isActiveProgramPayment(row: {
  refunded_at?: string | null;
}): boolean {
  return !row.refunded_at;
}

export function collectedAmountsExcludingRefunds(
  rows: ProgramPaymentAmountRow[] | null | undefined
): number[] {
  return (rows ?? [])
    .filter(isActiveProgramPayment)
    .map((row) => Number(row.amount || 0));
}

export function collectedAmountsByCampaign(
  rows: ProgramPaymentAmountRow[] | null | undefined
): Record<string, number[]> {
  const collectedBy: Record<string, number[]> = {};
  for (const row of rows ?? []) {
    if (!isActiveProgramPayment(row)) continue;
    const id = row.payment_campaign_id;
    if (!id) continue;
    (collectedBy[id] ??= []).push(Number(row.amount || 0));
  }
  return collectedBy;
}

export function paymentLinkStatusLabel(status: string): string {
  switch (status) {
    case "paid":
      return "Complete";
    case "refunded":
      return "Refunded";
    case "cancelled":
      return "Cancelled";
    default:
      return "Pending";
  }
}

export function programPaymentStatusLabel(refundedAt?: string | null): string {
  return refundedAt ? "Refunded" : "Complete";
}

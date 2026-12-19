export type PaymentRequestSource =
  | "organization_registration"
  | "payment_collection";

export function paymentRequestSourceFromRow(row: {
  request_source?: string | null;
  notes?: string | null;
}): PaymentRequestSource {
  if (row.request_source === "organization_registration") {
    return "organization_registration";
  }
  if (row.request_source === "payment_collection") {
    return "payment_collection";
  }
  const notes = row.notes?.trim() ?? "";
  if (notes.startsWith("Source: Organization registration")) {
    return "organization_registration";
  }
  return "payment_collection";
}

export function paymentRequestSourceLabel(source: PaymentRequestSource) {
  return source === "organization_registration"
    ? "Organization registration"
    : "Payment campaign request";
}

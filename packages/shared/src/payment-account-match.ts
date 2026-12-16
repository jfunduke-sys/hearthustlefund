/**
 * Detect likely duplicate payment-collection entities (same school / district).
 * Used on public request submit and SuperAdmin approve.
 */

export type PaymentEntityMatchInput = {
  organizationName: string;
  schoolDistrict: string;
  schoolState?: string | null;
  schoolCity?: string | null;
};

/** Lowercase, strip punctuation, collapse whitespace. */
export function normalizePaymentEntityKey(raw: string): string {
  return String(raw ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function paymentEntitiesLikelyMatch(
  a: PaymentEntityMatchInput,
  b: PaymentEntityMatchInput
): boolean {
  const orgA = normalizePaymentEntityKey(a.organizationName);
  const orgB = normalizePaymentEntityKey(b.organizationName);
  const distA = normalizePaymentEntityKey(a.schoolDistrict);
  const distB = normalizePaymentEntityKey(b.schoolDistrict);
  const stateA = normalizePaymentEntityKey(a.schoolState ?? "");
  const stateB = normalizePaymentEntityKey(b.schoolState ?? "");
  const cityA = normalizePaymentEntityKey(a.schoolCity ?? "");
  const cityB = normalizePaymentEntityKey(b.schoolCity ?? "");

  if (!orgA && !distA) return false;
  if (!orgB && !distB) return false;

  const stateOk =
    !stateA || !stateB || stateA === stateB;
  if (!stateOk) return false;

  // Same org name (+ state when both present)
  if (orgA && orgB && orgA === orgB) return true;

  // Same district (+ state when both present)
  if (distA && distB && distA === distB) return true;

  // Org matches the other side's district label (common intake mix-up)
  if (orgA && distB && orgA === distB) return true;
  if (orgB && distA && orgB === distA) return true;

  // Same city + same district fragment when org names are close substrings
  if (
    cityA &&
    cityB &&
    cityA === cityB &&
    distA &&
    distB &&
    (distA.includes(distB) || distB.includes(distA))
  ) {
    return true;
  }

  return false;
}

export const PAYMENT_ACCOUNT_DUPLICATE_PUBLIC_MESSAGE =
  "A payment collection account (or open request) already exists for this organization. Ask your account admin for an invite link instead of creating a second account. If you need help, contact Heart & Hustle at jason.fundukian@hearthustlefund.com or 708-845-0885.";

/** Same Main Organizer email already tied to an active account or open request. */
export const PAYMENT_ACCOUNT_EMAIL_IN_USE_PUBLIC_MESSAGE =
  "This email is already registered for an Organization Account (or has an open registration request). Sign in with Organizer Login, or contact Heart & Hustle if that account should be closed first: jason.fundukian@hearthustlefund.com or 708-845-0885.";

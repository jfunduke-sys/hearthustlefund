/**
 * Payment collection setup codes are stored as `PP-XXXX-XXXX` (see admin generator).
 */

export function normalizePaymentSetupCode(input: string): string {
  const alnum = input.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (alnum.length >= 10 && alnum.startsWith("PP")) {
    const eight = alnum.slice(2, 10);
    return `PP-${eight.slice(0, 4)}-${eight.slice(4)}`;
  }
  if (alnum.length === 8 && !alnum.startsWith("HH")) {
    // Bare 8 chars with no prefix — leave to caller; don't invent PP vs HH.
    return input.trim().toUpperCase();
  }
  return input.trim().toUpperCase().replace(/\s+/g, "");
}

export function isPaymentSetupCode(input: string): boolean {
  const alnum = input.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  return alnum.startsWith("PP") && alnum.length >= 10;
}

export function isFundraiserSetupCode(input: string): boolean {
  const alnum = input.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  return alnum.startsWith("HH") && alnum.length >= 10;
}

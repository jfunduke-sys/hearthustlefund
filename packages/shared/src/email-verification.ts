export const EMAIL_CODE_LENGTH = 6;
export const EMAIL_VERIFICATION_REQUIRED = "Verify your email to continue.";

/** Free events ask for a verified email when the organizer chose it, or by default when capped. */
export function eventRequiresVerifiedEmail(c: {
  kind?: string | null;
  amount_due?: number | string | null;
  max_tickets?: number | string | null;
  require_verified_email?: boolean | null;
}): boolean {
  if (c.kind !== "event" || c.amount_due == null || Number(c.amount_due) !== 0) return false;
  return c.require_verified_email ?? c.max_tickets != null;
}

export function verifiedEmailSettingCopy(on: boolean): string {
  return on
    ? "On — only people with a verified email can receive a ticket. One ticket per email. Ask guests to register before they arrive. Walk-ins without email get a comp ticket."
    : "Off — guests get a ticket right away with just a name. They confirm an email only to save it to an account.";
}

export const EXISTING_ACCOUNT_COPY = "This email already has an account. Sign in to continue.";

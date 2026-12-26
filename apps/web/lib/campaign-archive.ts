import { calendarDateInTimeZone } from "@heart-and-hustle/shared";

/** Closed with nothing left to pay out. */
export function campaignIsArchived(
  status: string,
  netBalance: number
): boolean {
  return String(status).toLowerCase() === "closed" && netBalance <= 0;
}

/** Closed, collected money still sitting in the campaign or event. */
export function campaignNeedsPayout(
  status: string,
  netBalance: number
): boolean {
  return String(status).toLowerCase() === "closed" && netBalance > 0;
}

function dateOnly(value: string | null | undefined): string | null {
  const match = String(value ?? "").match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

/** Completed, cancelled, or past the fundraiser end date. */
export function fundraiserIsClosed(
  status: string,
  endDate: string | null | undefined,
  now: Date = new Date()
): boolean {
  const normalized = String(status).toLowerCase();
  if (normalized === "completed" || normalized === "cancelled") return true;
  const end = dateOnly(endDate);
  if (!end) return false;
  return calendarDateInTimeZone(now) > end;
}

export function fundraiserIsArchived(
  status: string,
  endDate: string | null | undefined,
  netBalance: number,
  now?: Date
): boolean {
  return fundraiserIsClosed(status, endDate, now) && netBalance <= 0;
}

export function fundraiserNeedsPayout(
  status: string,
  endDate: string | null | undefined,
  netBalance: number,
  now?: Date
): boolean {
  return fundraiserIsClosed(status, endDate, now) && netBalance > 0;
}

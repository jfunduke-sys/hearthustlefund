import {
  addCalendarDaysYMD,
  calendarDateInTimeZone,
  CAMPAIGN_CALENDAR_TIME_ZONE,
} from "./campaign-window";
import { getEventDisplayStatus } from "./event-status";

/** Days a closed event, payment campaign, or fundraiser stays in the participant app. */
export const PARTICIPANT_PAST_VISIBILITY_DAYS = 10;

function dateOnly(value: string | null | undefined): string | null {
  const match = String(value ?? "").match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function chicagoDateFromTimestamp(
  value: string | null | undefined,
  timeZone: string = CAMPAIGN_CALENDAR_TIME_ZONE
): string | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return dateOnly(raw);
  return calendarDateInTimeZone(parsed, timeZone);
}

/** Last Central calendar day a closed item stays visible in the participant app. */
export function participantVisibleThroughYMD(closedOnYmd: string): string {
  return addCalendarDaysYMD(closedOnYmd, PARTICIPANT_PAST_VISIBILITY_DAYS);
}

/**
 * Current items stay visible. Closed items stay visible for 10 Central calendar
 * days after the close date, then drop off the participant app.
 */
export function isParticipantItemVisible(input: {
  closed: boolean;
  closedOnYmd?: string | null;
  now?: Date;
  timeZone?: string;
}): boolean {
  if (!input.closed) return true;
  const closedOn = dateOnly(input.closedOnYmd);
  if (!closedOn) return true;
  const today = calendarDateInTimeZone(
    input.now ?? new Date(),
    input.timeZone ?? CAMPAIGN_CALENDAR_TIME_ZONE
  );
  return today <= participantVisibleThroughYMD(closedOn);
}

export function fundraiserClosedOnYMD(input: {
  status?: string | null;
  endDate?: string | null;
  closedAt?: string | null;
  now?: Date;
}): string | null {
  const status = String(input.status ?? "active").toLowerCase();
  const end = dateOnly(input.endDate);
  const today = calendarDateInTimeZone(input.now ?? new Date());
  const closedByStatus = status === "completed" || status === "cancelled";
  const closedByDate = Boolean(end && today > end);
  if (!closedByStatus && !closedByDate) return null;
  return chicagoDateFromTimestamp(input.closedAt) ?? end ?? today;
}

export function isFundraiserVisibleToParticipant(input: {
  status?: string | null;
  endDate?: string | null;
  closedAt?: string | null;
  now?: Date;
}): boolean {
  const closedOn = fundraiserClosedOnYMD(input);
  return isParticipantItemVisible({
    closed: Boolean(closedOn),
    closedOnYmd: closedOn,
    now: input.now,
  });
}

export function paymentCampaignClosedOnYMD(input: {
  status?: string | null;
  kind?: string | null;
  closedAt?: string | null;
  endDate?: string | null;
  eventDate?: string | null;
  eventStartTime?: string | null;
  eventFinishTime?: string | null;
  now?: Date;
}): string | null {
  const kind = String(input.kind ?? "payment").toLowerCase();
  if (kind === "event") {
    const display = getEventDisplayStatus({
      status: String(input.status ?? "open"),
      eventDate: input.eventDate,
      eventStartTime: input.eventStartTime,
      eventFinishTime: input.eventFinishTime,
      now: input.now,
    });
    if (display !== "closed") return null;
    return (
      chicagoDateFromTimestamp(input.closedAt) ??
      dateOnly(input.eventDate) ??
      calendarDateInTimeZone(input.now ?? new Date())
    );
  }

  if (String(input.status ?? "open").toLowerCase() !== "closed") return null;
  return (
    chicagoDateFromTimestamp(input.closedAt) ??
    dateOnly(input.endDate) ??
    calendarDateInTimeZone(input.now ?? new Date())
  );
}

export function isPaymentMembershipVisibleToParticipant(input: {
  status?: string | null;
  kind?: string | null;
  closedAt?: string | null;
  endDate?: string | null;
  eventDate?: string | null;
  eventStartTime?: string | null;
  eventFinishTime?: string | null;
  now?: Date;
}): boolean {
  const closedOn = paymentCampaignClosedOnYMD(input);
  return isParticipantItemVisible({
    closed: Boolean(closedOn),
    closedOnYmd: closedOn,
    now: input.now,
  });
}

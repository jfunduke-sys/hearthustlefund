import {
  calendarDateInTimeZone,
  CAMPAIGN_CALENDAR_TIME_ZONE,
} from "./campaign-window";

export type EventDisplayStatus = "open" | "active" | "closed";

function normalizeDateOnly(s: string | null | undefined): string | null {
  const raw = String(s ?? "").trim();
  const m = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

/** `HH:MM` or `HH:MM:SS` → `HH:MM:SS`. */
export function normalizeEventTime(
  raw: string | null | undefined
): string | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  const m = s.match(/^(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  return `${m[1]}:${m[2]}:${m[3] ?? "00"}`;
}

function chicagoTimeHms(
  now: Date,
  timeZone: string = CAMPAIGN_CALENDAR_TIME_ZONE
): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const hour = parts.find((p) => p.type === "hour")?.value ?? "00";
  const minute = parts.find((p) => p.type === "minute")?.value ?? "00";
  const second = parts.find((p) => p.type === "second")?.value ?? "00";
  return `${hour}:${minute}:${second}`;
}

/**
 * Event status for organizers and guests.
 * - Closed: organizer closed it, or the event date/finish time has passed
 * - Open: before the event date, or on the event date before the optional start time
 * - Active: on the event date, from start time (or midnight) through finish time (or 11:59pm Central)
 */
export function getEventDisplayStatus(input: {
  status: string;
  eventDate?: string | null;
  eventStartTime?: string | null;
  eventFinishTime?: string | null;
  now?: Date;
  timeZone?: string;
}): EventDisplayStatus {
  if (String(input.status).toLowerCase() === "closed") return "closed";
  const timeZone = input.timeZone ?? CAMPAIGN_CALENDAR_TIME_ZONE;
  const now = input.now ?? new Date();
  const eventDate = normalizeDateOnly(input.eventDate);
  if (!eventDate) return "active";

  const today = calendarDateInTimeZone(now, timeZone);
  if (today < eventDate) return "open";
  if (today > eventDate) return "closed";

  const nowTime = chicagoTimeHms(now, timeZone);
  const startTime = normalizeEventTime(input.eventStartTime);
  const finishTime = normalizeEventTime(input.eventFinishTime);
  if (startTime && nowTime < startTime) return "open";
  if (finishTime && nowTime > finishTime) return "closed";
  return "active";
}

export function eventShouldAutoClose(input: {
  status: string;
  eventDate?: string | null;
  eventStartTime?: string | null;
  eventFinishTime?: string | null;
  now?: Date;
}): boolean {
  if (String(input.status).toLowerCase() !== "open") return false;
  return getEventDisplayStatus(input) === "closed";
}

export function formatEventSchedule(input: {
  eventDate?: string | null;
  eventStartTime?: string | null;
  eventFinishTime?: string | null;
}): string {
  const date = normalizeDateOnly(input.eventDate);
  if (!date) return "No event date";
  const [y, m, d] = date.split("-");
  const dateLabel = `${Number(m)}/${Number(d)}/${y}`;
  const start = normalizeEventTime(input.eventStartTime);
  const finish = normalizeEventTime(input.eventFinishTime);
  const fmt = (t: string) => {
    const [hh, mm] = t.split(":");
    const hour = Number(hh);
    const suffix = hour >= 12 ? "PM" : "AM";
    const h12 = hour % 12 === 0 ? 12 : hour % 12;
    return `${h12}:${mm} ${suffix}`;
  };
  if (start && finish) return `${dateLabel} · ${fmt(start)} – ${fmt(finish)}`;
  if (start) return `${dateLabel} · starts ${fmt(start)}`;
  if (finish) return `${dateLabel} · ends ${fmt(finish)}`;
  return dateLabel;
}

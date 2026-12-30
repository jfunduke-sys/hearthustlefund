import { FREE_STUDENT_PASS_NAME, GUEST_APPROVAL_LABEL, isPassLocked, type PublicEventPass } from "./event-passes";
import { PARTICIPANT_PAST_VISIBILITY_DAYS } from "./participant-visibility";

export type MyEventSection = "active" | "checked_in" | "past";

type MyEventInput = {
  eventDate?: string | null;
  eventEnded?: boolean;
  ticketStatus?: string | null;
  passes?: Pick<PublicEventPass, "status" | "approvalStatus">[];
};

export const EVENT_EXPIRED_NOTE = "This event has ended. This ticket has expired.";

export const END_EVENT_CONFIRM =
  "End this event? Sales will stop and guest tickets will show as expired, without their QR codes. Wait until everyone has arrived.";

export const MY_EVENT_SECTIONS: { key: MyEventSection; title: string | null; note: string | null }[] = [
  { key: "active", title: null, note: null },
  { key: "checked_in", title: "Checked In", note: "These tickets have been scanned." },
  {
    key: "past",
    title: "Past & Inactive Tickets",
    note: `Tickets for ended events stay here for ${PARTICIPANT_PAST_VISIBILITY_DAYS} days.`,
  },
];

/** Where a ticket belongs in My Events. A double ticket stays active until both are done. */
export function myEventSection(m: MyEventInput): MyEventSection {
  if (m.eventEnded) return "past";
  const passes: Pick<PublicEventPass, "status" | "approvalStatus">[] = m.passes?.length
    ? m.passes
    : [{ status: m.ticketStatus ?? "", approvalStatus: null }];
  if (passes.some((p) => p.status !== "checked_in" && p.status !== "void" && p.approvalStatus !== "declined")) {
    return "active";
  }
  return passes.some((p) => p.status === "checked_in") ? "checked_in" : "past";
}

export function groupMyEvents<T extends MyEventInput>(events: T[]) {
  return MY_EVENT_SECTIONS.map((section) => {
    const items = events.filter((m) => myEventSection(m) === section.key);
    const dir = section.key === "past" ? -1 : 1;
    items.sort((a, b) => {
      if (!a.eventDate || !b.eventDate) return Number(!a.eventDate) - Number(!b.eventDate);
      return dir * a.eventDate.localeCompare(b.eventDate);
    });
    return { ...section, items };
  }).filter((s) => s.items.length > 0);
}

/** Badge and note for a ticket that can no longer be scanned. */
export function inactiveTicketCopy(
  status: string | null | undefined,
  eventEnded: boolean | undefined
): { badge: string; note: string } | null {
  if (status === "checked_in") return { badge: "Used", note: "This ticket has already been scanned." };
  if (status === "void") return { badge: "Void", note: "This ticket is no longer valid." };
  if (eventEnded) {
    return status
      ? { badge: "Expired", note: EVENT_EXPIRED_NOTE }
      : { badge: "Ended", note: "This event has ended." };
  }
  return null;
}

export function myEventsSummary(events: MyEventInput[]): string | null {
  if (!events.length) return null;
  const past = events.filter((m) => myEventSection(m) === "past").length;
  const current = events.length - past;
  const now = current ? `${current} ticket${current === 1 ? "" : "s"}` : "No upcoming tickets";
  return past ? `${now} · ${past} past` : now;
}

export const MY_EVENTS_LEDE =
  "Select an event to open its ticket, then show the admit code at the door. Each code works once.";

/** Splits an event date label into its day and optional hours for the collapsed ticket. */
export function myEventDateParts(label: string | null | undefined): { day: string; hours: string | null } | null {
  const [day, hours] = (label ?? "").split(" · ");
  if (!day) return null;
  return { day, hours: hours ? hours.charAt(0).toUpperCase() + hours.slice(1) : null };
}

export type CollapsedTicketLabel = { text: string; tone: "good" | "wait" | "bad" | "neutral" | "info" };

type CollapsedTicketInput = Omit<MyEventInput, "passes"> & {
  paid: boolean;
  amountDue: number;
  complimentary?: boolean;
  admitCode?: string | null;
  admitUrl?: string | null;
  passes?: Pick<PublicEventPass, "status" | "approvalStatus" | "kind">[];
};

/** Short status labels shown on a collapsed My Events ticket. */
export function collapsedTicketLabels(m: CollapsedTicketInput): CollapsedTicketLabel[] {
  const neutral = (text: string): CollapsedTicketLabel[] => [{ text, tone: "neutral" }];
  const paidLabel: CollapsedTicketLabel = {
    text: m.complimentary || m.amountDue === 0 ? "Ready" : "Paid",
    tone: "good",
  };
  const passes = m.passes ?? [];

  if (!passes.length) {
    const inactive = inactiveTicketCopy(m.ticketStatus, m.eventEnded);
    if (inactive) return neutral(inactive.badge);
    const ready = m.paid || (m.amountDue === 0 && Boolean(m.admitCode || m.admitUrl));
    return [ready ? paidLabel : { text: "Unpaid", tone: "bad" }];
  }

  const live = passes.filter((p) => p.status !== "void");
  const used = live.some((p) => p.status === "checked_in");
  const unused = live.filter((p) => p.status !== "checked_in");
  if (!live.length) return neutral("Void");
  if (m.eventEnded) return neutral(unused.length ? "Expired" : "Used");

  const pair = passes.length > 1;
  const waiting = unused.some((p) => p.approvalStatus === "pending");
  const declined = unused.some((p) => p.approvalStatus === "declined");
  const labels: CollapsedTicketLabel[] = [];
  if (passes[0]!.kind === "student") labels.push({ text: FREE_STUDENT_PASS_NAME, tone: "info" });
  else if (pair && !waiting && !declined) labels.push({ text: "Double ticket", tone: "info" });

  if (unused.some((p) => !isPassLocked(p.approvalStatus))) {
    if (passes[0]!.kind !== "student") labels.push(paidLabel);
  } else if (used && !waiting) {
    labels.push({ text: "Used", tone: "neutral" });
  }
  if (waiting) labels.push({ text: pair ? "Guest Pending" : GUEST_APPROVAL_LABEL.pending, tone: "wait" });
  if (declined) labels.push({ text: pair ? "Guest Declined" : GUEST_APPROVAL_LABEL.declined, tone: "bad" });
  return labels;
}

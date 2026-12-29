import type { EventPassDetails, EventPassSettings } from "@heart-and-hustle/shared";
import { loadEventPassSettings, loadPassesForCampaign, passDetails } from "@/lib/event-passes";

export type OrganizerPass = EventPassDetails & {
  ticketId: string;
  orderId: string | null;
  status: string;
  guestFirstName: string;
  guestLastName: string;
  decidedBy: string | null;
  decidedAt: string | null;
  revokedBy: string | null;
};

export type EventPassDashboard = {
  settings: EventPassSettings;
  studentCode: string | null;
  passes: OrganizerPass[];
  studentCounts: { claimed: number; checkedIn: number; revoked: number };
};

export async function loadEventPassDashboard(
  campaignId: string
): Promise<{ dashboard: EventPassDashboard; studentParticipantIds: Set<string> }> {
  const [settings, rows] = await Promise.all([
    loadEventPassSettings(campaignId),
    loadPassesForCampaign(campaignId),
  ]);
  const students = rows.filter((r) => r.pass_kind === "student");
  const { studentCode, ...rest } = settings;
  return {
    studentParticipantIds: new Set(
      students.map((r) => r.payment_campaign_participant_id).filter((id): id is string => Boolean(id))
    ),
    dashboard: {
      settings: rest,
      studentCode: settings.studentEnabled ? studentCode : null,
      passes: rows.map((r) => ({
        ...passDetails(r, rows),
        ticketId: r.id,
        orderId: r.double_order_id,
        status: r.status,
        guestFirstName: r.guest_first_name ?? "",
        guestLastName: r.guest_last_name ?? "",
        decidedBy: r.decided_by_label,
        decidedAt: r.decided_at,
        revokedBy: r.revoked_by_label,
      })),
      studentCounts: {
        claimed: students.filter((r) => r.status !== "void").length,
        checkedIn: students.filter((r) => r.status === "checked_in").length,
        revoked: students.filter((r) => r.status === "void").length,
      },
    },
  };
}

import { ticketEventInfo, type TicketEventInfo } from "@heart-and-hustle/shared";
import { createAdminClient } from "@/lib/supabase/admin";

export function ticketEventInfoFromRow(row: Record<string, unknown> | null | undefined): TicketEventInfo {
  const text = (k: string) => (typeof row?.[k] === "string" ? (row[k] as string) : null);
  return ticketEventInfo({
    status: text("status"),
    eventDate: text("event_date"),
    eventStartTime: text("event_start_time"),
    eventFinishTime: text("event_finish_time"),
  });
}

export const TICKET_EVENT_COLUMNS = "status, event_date, event_start_time, event_finish_time";

export async function loadTicketEventInfo(campaignId: string): Promise<TicketEventInfo> {
  const { data } = await createAdminClient()
    .from("payment_campaigns")
    .select(TICKET_EVENT_COLUMNS)
    .eq("id", campaignId)
    .maybeSingle();
  return ticketEventInfoFromRow(data);
}

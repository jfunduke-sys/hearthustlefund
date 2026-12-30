import { createAdminClient } from "@/lib/supabase/admin";
import { shortCache } from "@/lib/short-cache";
import { TICKET_EVENT_COLUMNS, ticketEventInfoFromRow } from "@/lib/ticket-event-info";

const EVENT_TTL_MS = 5000;

/** Event details shared by every guest who has a ticket open. */
export async function loadLiveEvent(campaignId: string, accountId: string) {
  const [camp, organizationName] = await Promise.all([
    shortCache(`event:${campaignId}`, EVENT_TTL_MS, async () => {
      const { data, error } = await createAdminClient()
        .from("payment_campaigns")
        .select(`title, kind, light_show_enabled, light_show_join_code, ${TICKET_EVENT_COLUMNS}`)
        .eq("id", campaignId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data ?? {}) as Record<string, unknown>;
    }),
    shortCache(`org:${accountId}`, 60000, async () => {
      const { data, error } = await createAdminClient()
        .from("payment_accounts")
        .select("organization_name")
        .eq("id", accountId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data?.organization_name as string) || "Organization";
    }),
  ]);
  const info = ticketEventInfoFromRow(camp);
  const code = (camp.light_show_join_code as string | null) || null;
  return {
    ...info,
    campaignTitle: (camp.title as string) || "Event",
    organizationName,
    lightShowJoinCode: camp.kind === "event" && camp.light_show_enabled === true && !info.eventEnded ? code : null,
  };
}

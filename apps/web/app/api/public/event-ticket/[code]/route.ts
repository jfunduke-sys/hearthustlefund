import { NextResponse } from "next/server";
import { parseAdmitScanPayload, passLightShowCode } from "@heart-and-hustle/shared";
import { EVENT_PASS_SELECT, passRowUsable, type EventPassRow } from "@/lib/event-passes";
import { loadLiveEvent } from "@/lib/event-live";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/** Polled by open ticket pages: one fresh read per ticket, shared event details. */
export async function GET(
  _request: Request,
  { params }: { params: { code: string } }
) {
  const code = parseAdmitScanPayload(params.code);
  const notFound = () => NextResponse.json({ error: "Ticket not found." }, { status: 404 });
  const unavailable = () => NextResponse.json({ error: "Try again shortly." }, { status: 503 });
  if (!code) return notFound();

  const { data, error } = await createAdminClient()
    .from("event_tickets")
    .select(EVENT_PASS_SELECT)
    .eq("admit_code", code)
    .maybeSingle();
  if (error) return unavailable();
  if (!data) return notFound();
  const ticket = data as unknown as EventPassRow;

  let event;
  try {
    event = await loadLiveEvent(ticket.payment_campaign_id, ticket.payment_account_id);
  } catch {
    return unavailable();
  }
  const base = {
    status: ticket.status,
    holderName: ticket.holder_name || "Guest",
    campaignTitle: event.campaignTitle,
    organizationName: event.organizationName,
  };
  const headers = { "Cache-Control": "no-store" };
  if (ticket.pass_kind && (ticket.pass_kind as string) !== "standard") {
    const open = Boolean(event.lightShowJoinCode) && passRowUsable(ticket);
    return NextResponse.json(
      {
        ...base,
        lightShowEnabled: open,
        lightShowJoinCode: open ? passLightShowCode(ticket.pass_token) : null,
      },
      { headers }
    );
  }
  return NextResponse.json(
    {
      ...base,
      eventEnded: event.eventEnded,
      lightShowEnabled: Boolean(event.lightShowJoinCode),
      lightShowJoinCode: event.lightShowJoinCode,
    },
    { headers }
  );
}

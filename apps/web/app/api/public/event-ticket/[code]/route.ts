import { NextResponse } from "next/server";
import { loadEventTicketByAdmitCode } from "@/lib/event-tickets";
import { publicLightShowStateForCampaign } from "@/lib/light-show-server";
import { passLightShowCode } from "@heart-and-hustle/shared";
import { loadPassBy, passRowUsable } from "@/lib/event-passes";
import { loadTicketEventInfo } from "@/lib/ticket-event-info";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: { code: string } }
) {
  const ticket = await loadEventTicketByAdmitCode(params.code);
  if (!ticket) {
    return NextResponse.json({ error: "Ticket not found." }, { status: 404 });
  }
  const [show, pass, info] = await Promise.all([
    publicLightShowStateForCampaign(ticket.campaignId),
    loadPassBy("id", ticket.id),
    loadTicketEventInfo(ticket.campaignId),
  ]);
  const lightShow = info.eventEnded ? null : show;
  if (pass) {
    const open = lightShow?.enabled === true && passRowUsable(pass);
    return NextResponse.json(
      {
        status: ticket.status,
        holderName: ticket.holderName,
        campaignTitle: ticket.campaignTitle,
        organizationName: ticket.organizationName,
        lightShowEnabled: open,
        lightShowJoinCode: open ? passLightShowCode(pass.pass_token) : null,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }
  return NextResponse.json(
    {
      status: ticket.status,
      eventEnded: info.eventEnded,
      holderName: ticket.holderName,
      campaignTitle: ticket.campaignTitle,
      organizationName: ticket.organizationName,
      lightShowEnabled: lightShow?.enabled === true,
      lightShowJoinCode:
        lightShow?.enabled === true ? lightShow.joinCode : null,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

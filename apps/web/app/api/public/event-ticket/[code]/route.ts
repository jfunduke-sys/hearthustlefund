import { NextResponse } from "next/server";
import { loadEventTicketByAdmitCode } from "@/lib/event-tickets";
import { publicLightShowStateForCampaign } from "@/lib/light-show-server";
import { passLightShowCode } from "@heart-and-hustle/shared";
import { loadPassBy, passRowUsable } from "@/lib/event-passes";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: { code: string } }
) {
  const ticket = await loadEventTicketByAdmitCode(params.code);
  if (!ticket) {
    return NextResponse.json({ error: "Ticket not found." }, { status: 404 });
  }
  const lightShow = await publicLightShowStateForCampaign(ticket.campaignId);
  const pass = await loadPassBy("id", ticket.id);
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

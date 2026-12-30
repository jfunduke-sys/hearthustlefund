import { NextResponse } from "next/server";
import { loadSharedLightShow, noteLightShowGuest } from "@/lib/light-show-server";
import { LIGHT_SHOW_ENDED_MESSAGE, isBeatDeviceId } from "@/lib/light-show";
import { parsePassLightShowCode } from "@heart-and-hustle/shared";
import { resolvePassLightShow } from "@/lib/event-passes";
import { shortCache } from "@/lib/short-cache";

export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };
const notFound = () => NextResponse.json({ error: "Show not found." }, { status: 404 });

export async function GET(
  request: Request,
  { params }: { params: { code: string } }
) {
  try {
    const passToken = parsePassLightShowCode(params.code);
    let show;
    if (passToken) {
      const access = await shortCache(`pass:${passToken}`, 15000, () => resolvePassLightShow(passToken));
      if (!access.ok) {
        return NextResponse.json({ error: access.error }, { status: access.status, headers });
      }
      show = await loadSharedLightShow("id", access.campaignId);
    } else {
      show = await loadSharedLightShow("code", params.code.slice(0, 40));
    }
    if (!show) return notFound();
    if (show.ended) {
      return NextResponse.json({ error: LIGHT_SHOW_ENDED_MESSAGE, eventEnded: true }, { status: 403, headers });
    }
    if (!show.state) {
      return NextResponse.json({ error: "This light show is not open yet." }, { status: 403 });
    }
    const guest = new URL(request.url).searchParams.get("g");
    if (isBeatDeviceId(guest)) noteLightShowGuest(show.campaignId, guest);
    return NextResponse.json(passToken ? { ...show.state, joinCode: params.code } : show.state, { headers });
  } catch (e: unknown) {
    // Guests stay in the show through a brief outage.
    console.error("[light show]", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Could not reach the show. Try again." }, { status: 503, headers });
  }
}

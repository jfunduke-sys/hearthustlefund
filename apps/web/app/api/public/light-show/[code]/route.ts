import { NextResponse } from "next/server";
import {
  lightShowEventEnded,
  loadLightShowCampaignByCode,
  loadLightShowCampaignById,
  loadOrCreateLightShowSession,
  toPublicLightShowState,
} from "@/lib/light-show-server";
import { LIGHT_SHOW_ENDED_MESSAGE } from "@/lib/light-show";
import { parsePassLightShowCode } from "@heart-and-hustle/shared";
import { resolvePassLightShow } from "@/lib/event-passes";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: { code: string } }
) {
  const passToken = parsePassLightShowCode(params.code);
  let campaign;
  if (passToken) {
    const access = await resolvePassLightShow(passToken);
    if (!access.ok) {
      return NextResponse.json(
        { error: access.error },
        { status: access.status, headers: { "Cache-Control": "no-store" } }
      );
    }
    campaign = await loadLightShowCampaignById(access.campaignId);
  } else {
    campaign = await loadLightShowCampaignByCode(params.code);
  }
  if (!campaign) {
    return NextResponse.json({ error: "Show not found." }, { status: 404 });
  }
  if (lightShowEventEnded(campaign)) {
    await loadOrCreateLightShowSession(campaign).catch(() => undefined);
    return NextResponse.json(
      { error: LIGHT_SHOW_ENDED_MESSAGE, eventEnded: true },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (campaign.light_show_enabled !== true) {
    return NextResponse.json(
      { error: "This light show is not open yet." },
      { status: 403 }
    );
  }
  try {
    const session = await loadOrCreateLightShowSession(campaign);
    const state = toPublicLightShowState(campaign, session);
    return NextResponse.json(passToken ? { ...state, joinCode: params.code } : state, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e: unknown) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not load the show." },
      { status: 500 }
    );
  }
}

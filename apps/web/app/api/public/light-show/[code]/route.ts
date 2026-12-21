import { NextResponse } from "next/server";
import {
  loadLightShowCampaignByCode,
  loadOrCreateLightShowSession,
  toPublicLightShowState,
} from "@/lib/light-show-server";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: { code: string } }
) {
  const campaign = await loadLightShowCampaignByCode(params.code);
  if (!campaign) {
    return NextResponse.json({ error: "Show not found." }, { status: 404 });
  }
  if (campaign.light_show_enabled !== true) {
    return NextResponse.json(
      { error: "This light show is not open yet." },
      { status: 403 }
    );
  }
  try {
    const session = await loadOrCreateLightShowSession(campaign);
    return NextResponse.json(toPublicLightShowState(campaign, session), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e: unknown) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not load the show." },
      { status: 500 }
    );
  }
}

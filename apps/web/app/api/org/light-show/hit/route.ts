import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireEventCheckInAccess } from "@/lib/event-check-in-access";
import {
  isBeatDeviceId,
  normalizeLightShowPreset,
  parseLightShowHit,
} from "@/lib/light-show";
import {
  beatListenerIsActive,
  broadcastLightShowHit,
  loadLightShowCampaignById,
  loadOrCreateLightShowSession,
} from "@/lib/light-show-server";

export const dynamic = "force-dynamic";

type HitBody = {
  campaignId?: string;
  deviceId?: string;
  seq?: number;
  playAtServerMs?: number;
  pulseMs?: number;
  strength?: number;
};

export async function POST(request: Request) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to run the light show." }, { status: 401 });
  }

  let body: HitBody;
  try {
    body = (await request.json()) as HitBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const campaignId = String(body.campaignId ?? "").trim();
  const deviceId = String(body.deviceId ?? "").trim();
  if (!campaignId || !isBeatDeviceId(deviceId)) {
    return NextResponse.json({ error: "Missing light show hit." }, { status: 400 });
  }

  try {
    await requireEventCheckInAccess({ userId: user.id, campaignId });
    const campaign = await loadLightShowCampaignById(campaignId);
    if (!campaign) {
      return NextResponse.json({ error: "Event not found." }, { status: 404 });
    }
    const session = await loadOrCreateLightShowSession(campaign);
    if (
      session.status !== "running" ||
      normalizeLightShowPreset(session.preset_type) !== "beat_flash"
    ) {
      return NextResponse.json({ error: "Beat Flash is not running." }, { status: 409 });
    }
    if (
      !beatListenerIsActive(session) ||
      session.beat_listener_user_id !== user.id ||
      session.beat_listener_device_id !== deviceId
    ) {
      return NextResponse.json(
        { error: "Only the beat microphone device can send hits." },
        { status: 409 }
      );
    }

    const hit = parseLightShowHit({
      campaignId,
      epoch: Number(session.epoch) || 0,
      seq: body.seq,
      playAtServerMs: body.playAtServerMs,
      pulseMs: body.pulseMs,
      strength: body.strength,
    });
    if (!hit) {
      return NextResponse.json({ error: "Invalid hit." }, { status: 400 });
    }

    await broadcastLightShowHit(hit);
    return NextResponse.json({ ok: true, epoch: hit.epoch });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "Could not send the hit.";
    const status = message.includes("access") || message.includes("Sign in") ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

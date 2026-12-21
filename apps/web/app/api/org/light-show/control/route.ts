import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireEventCheckInAccess } from "@/lib/event-check-in-access";
import { allocateLightShowJoinCode } from "@/lib/event-tickets";
import {
  BEAT_FLASH_MAX_BPM,
  isBeatDeviceId,
  isLightShowPreset,
  normalizeLightShowPreset,
  type LightShowPreset,
} from "@/lib/light-show";
import {
  beatListenerIsActive,
  broadcastLightShowState,
  claimBeatListener,
  heartbeatBeatListener,
  loadLightShowCampaignById,
  loadOrCreateLightShowSession,
  loadOrganizerBeatLabel,
  releaseBeatListener,
  toLightShowState,
  toPublicLightShowState,
} from "@/lib/light-show-server";

export const dynamic = "force-dynamic";

type ControlBody = {
  campaignId?: string;
  action?: string;
  enabled?: boolean;
  presetType?: string;
  colors?: unknown;
  bpm?: number | null;
  beatZeroServerMs?: number | null;
  deviceId?: string;
};

export async function POST(request: Request) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to run the light show." }, { status: 401 });
  }

  let body: ControlBody;
  try {
    body = (await request.json()) as ControlBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const campaignId = String(body.campaignId ?? "").trim();
  const action = String(body.action ?? "").trim();
  if (!campaignId || !action) {
    return NextResponse.json({ error: "Missing light show action." }, { status: 400 });
  }

  try {
    const access = await requireEventCheckInAccess({ userId: user.id, campaignId });
    const admin = createAdminClient();
    const deviceId = String(body.deviceId ?? "").trim();
    if (deviceId && !isBeatDeviceId(deviceId)) {
      return NextResponse.json({ error: "Invalid device." }, { status: 400 });
    }
    let campaign = await loadLightShowCampaignById(campaignId);
    if (!campaign) {
      return NextResponse.json({ error: "Event not found." }, { status: 404 });
    }

    if (!campaign.light_show_join_code) {
      const code = await allocateLightShowJoinCode(admin);
      await admin
        .from("payment_campaigns")
        .update({ light_show_join_code: code })
        .eq("id", campaignId);
      campaign = { ...campaign, light_show_join_code: code };
    }

    if (action === "enable" || action === "disable") {
      const enabled = action === "enable";
      await admin
        .from("payment_campaigns")
        .update({ light_show_enabled: enabled })
        .eq("id", campaignId);
      campaign = { ...campaign, light_show_enabled: enabled };
    }

    const session = await loadOrCreateLightShowSession(campaign);
    const patch: Record<string, unknown> = {
      updated_by: user.id,
      updated_at: new Date().toISOString(),
    };

    if (action === "beat_claim") {
      if (!deviceId) {
        return NextResponse.json({ error: "Missing device." }, { status: 400 });
      }
      const label = await loadOrganizerBeatLabel({
        userId: user.id,
        campaignId,
        paymentAccountId: access.paymentAccountId,
        role: access.role,
      });
      const claimed = await claimBeatListener({
        campaignId,
        userId: user.id,
        deviceId,
        name: label.name,
        roleLabel: label.roleLabel,
      });
      const nextCampaign = (await loadLightShowCampaignById(campaignId)) ?? campaign;
      const nextSession = await loadOrCreateLightShowSession(nextCampaign);
      const state = toLightShowState(nextCampaign, nextSession);
      if (!claimed.ok) {
        return NextResponse.json(
          {
            ...state,
            error: `${claimed.holderName} (${claimed.holderRole}) already has the beat microphone on.`,
          },
          { status: 409 }
        );
      }
      await broadcastLightShowState(
        toPublicLightShowState(nextCampaign, nextSession)
      ).catch(() => undefined);
      return NextResponse.json(state);
    }

    if (action === "beat_heartbeat") {
      if (!deviceId) {
        return NextResponse.json({ error: "Missing device." }, { status: 400 });
      }
      const held = await heartbeatBeatListener({
        campaignId,
        userId: user.id,
        deviceId,
      });
      const nextCampaign = (await loadLightShowCampaignById(campaignId)) ?? campaign;
      const nextSession = await loadOrCreateLightShowSession(nextCampaign);
      const state = toLightShowState(nextCampaign, nextSession);
      if (!held) {
        return NextResponse.json(
          { ...state, error: "This device no longer holds the beat microphone." },
          { status: 409 }
        );
      }
      return NextResponse.json(state);
    }

    if (action === "beat_release" || action === "disable") {
      if (deviceId) {
        await releaseBeatListener({
          campaignId,
          userId: user.id,
          deviceId,
        });
      }
    }

    if (action === "preset" && isLightShowPreset(body.presetType)) {
      patch.preset_type = body.presetType as LightShowPreset;
      patch.mode = body.presetType === "beat_flash" ? "beat" : "preset";
    }
    if (action === "start") {
      const preset = normalizeLightShowPreset(
        body.presetType && isLightShowPreset(body.presetType)
          ? body.presetType
          : session.preset_type
      );
      patch.status = "running";
      patch.start_server_ms = Date.now() + 2500;
      patch.epoch = (Number(session.epoch) || 0) + 1;
      patch.preset_type = preset;
      if (preset === "beat_flash") {
        if (!beatListenerIsActive(session)) {
          return NextResponse.json(
            { error: "Turn on the beat microphone on one organizer device first." },
            { status: 400 }
          );
        }
        const bpm = Number(body.bpm ?? session.bpm);
        if (!Number.isFinite(bpm) || bpm < 40) {
          return NextResponse.json(
            { error: "Wait until the listening device hears a steady beat." },
            { status: 400 }
          );
        }
        patch.mode = "beat";
        patch.bpm = Math.min(BEAT_FLASH_MAX_BPM, Math.max(40, bpm));
        const liveBeatZero = Number(body.beatZeroServerMs ?? session.beat_zero_server_ms);
        patch.beat_zero_server_ms = Number.isFinite(liveBeatZero)
          ? liveBeatZero
          : Date.now();
      } else {
        patch.mode = "preset";
      }
    }
    if (action === "beat") {
      const bpm = Number(body.bpm);
      const beatZero = Number(body.beatZeroServerMs);
      if (!Number.isFinite(bpm) || bpm < 40 || bpm > BEAT_FLASH_MAX_BPM) {
        return NextResponse.json({ error: "Beat is not locked yet." }, { status: 400 });
      }
      if (
        !deviceId ||
        !beatListenerIsActive(session) ||
        session.beat_listener_user_id !== user.id ||
        session.beat_listener_device_id !== deviceId
      ) {
        return NextResponse.json(
          { error: "Only the beat microphone device can send the beat." },
          { status: 409 }
        );
      }
      const liveBeatZero = Number.isFinite(beatZero) ? beatZero : Date.now();
      const liveSession = {
        ...session,
        mode: "beat",
        preset_type: "beat_flash",
        bpm,
        beat_zero_server_ms: liveBeatZero,
      };
      const liveState = toLightShowState(campaign, liveSession);
      await broadcastLightShowState(toPublicLightShowState(campaign, liveSession)).catch(
        (err: unknown) => {
          console.error(
            "[light show beat broadcast]",
            err instanceof Error ? err.message : err
          );
        }
      );
      const { error } = await admin
        .from("light_show_sessions")
        .update({
          mode: "beat",
          preset_type: "beat_flash",
          bpm,
          beat_zero_server_ms: liveBeatZero,
          updated_by: user.id,
          updated_at: new Date().toISOString(),
        })
        .eq("payment_campaign_id", campaignId);
      if (error) throw new Error(error.message);
      return NextResponse.json(liveState);
    }
    if (action === "disable") {
      patch.status = "ended";
      patch.epoch = (Number(session.epoch) || 0) + 1;
    }
    if (action === "stop") {
      patch.status = "ended";
      patch.epoch = (Number(session.epoch) || 0) + 1;
    }
    if (action === "blackout") {
      patch.status = "blackout";
      patch.epoch = (Number(session.epoch) || 0) + 1;
    }
    if (action === "idle") {
      patch.status = "idle";
    }

    if (Object.keys(patch).length > 2) {
      const { error } = await admin
        .from("light_show_sessions")
        .update(patch)
        .eq("payment_campaign_id", campaignId);
      if (error) throw new Error(error.message);
    }

    const nextCampaign = (await loadLightShowCampaignById(campaignId)) ?? campaign;
    const nextSession = await loadOrCreateLightShowSession(nextCampaign);
    const state = toLightShowState(nextCampaign, nextSession);
    await broadcastLightShowState(
      toPublicLightShowState(nextCampaign, nextSession)
    ).catch((err: unknown) => {
      console.error(
        "[light show broadcast]",
        err instanceof Error ? err.message : err
      );
    });
    return NextResponse.json(state);
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "Could not update the light show.";
    const status = message.includes("access") || message.includes("Sign in") ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function GET(request: Request) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in to run the light show." }, { status: 401 });
  }
  const campaignId = new URL(request.url).searchParams.get("campaignId")?.trim() ?? "";
  if (!campaignId) {
    return NextResponse.json({ error: "Missing event." }, { status: 400 });
  }
  try {
    await requireEventCheckInAccess({ userId: user.id, campaignId });
    const admin = createAdminClient();
    let campaign = await loadLightShowCampaignById(campaignId);
    if (!campaign) {
      return NextResponse.json({ error: "Event not found." }, { status: 404 });
    }
    if (!campaign.light_show_join_code) {
      const code = await allocateLightShowJoinCode(admin);
      await admin
        .from("payment_campaigns")
        .update({ light_show_join_code: code })
        .eq("id", campaignId);
      campaign = { ...campaign, light_show_join_code: code };
    }
    const session = await loadOrCreateLightShowSession(campaign);
    return NextResponse.json(toLightShowState(campaign, session), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : "Could not load the light show.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

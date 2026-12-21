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
  parseBeatTimesMs,
  parseMatchEnvelope,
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
  fileName?: string;
  durationMs?: number;
  beatTimesMs?: unknown;
  matchEnvelope?: unknown;
  songStartServerMs?: number | null;
};

function requireBeatMic(
  session: {
    beat_listener_user_id?: string | null;
    beat_listener_device_id?: string | null;
    beat_listener_heartbeat_at?: string | null;
  },
  userId: string,
  deviceId: string
) {
  return (
    Boolean(deviceId) &&
    beatListenerIsActive(session) &&
    session.beat_listener_user_id === userId &&
    session.beat_listener_device_id === deviceId
  );
}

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

    if (action === "save_intro") {
      if (session.status === "armed" || (session.intro_active === true && session.status === "running")) {
        return NextResponse.json(
          { error: "Stop the intro show before changing the song." },
          { status: 400 }
        );
      }
      const beatTimesMs = parseBeatTimesMs(body.beatTimesMs);
      const matchEnvelope = parseMatchEnvelope(body.matchEnvelope);
      const durationMs = Math.round(Number(body.durationMs));
      const bpm = Number(body.bpm);
      const fileName = String(body.fileName ?? "").trim().slice(0, 180);
      if (!beatTimesMs || !matchEnvelope) {
        return NextResponse.json(
          { error: "Could not save the beat map for that song." },
          { status: 400 }
        );
      }
      if (!Number.isFinite(durationMs) || durationMs < 4000 || durationMs > 10 * 60 * 1000) {
        return NextResponse.json({ error: "That song length is not usable." }, { status: 400 });
      }
      if (!Number.isFinite(bpm) || bpm < 40 || bpm > BEAT_FLASH_MAX_BPM) {
        return NextResponse.json({ error: "That song's beat is outside the flashlight range." }, { status: 400 });
      }
      patch.intro_file_name = fileName || "Intro song";
      patch.intro_duration_ms = durationMs;
      patch.intro_bpm = bpm;
      patch.intro_beat_times_ms = beatTimesMs;
      patch.intro_match_envelope = matchEnvelope;
      patch.intro_active = false;
      patch.bpm = bpm;
    }
    if (action === "clear_intro") {
      if (session.status === "armed" || (session.intro_active === true && session.status === "running")) {
        return NextResponse.json(
          { error: "Stop the intro show before removing the song." },
          { status: 400 }
        );
      }
      patch.intro_file_name = null;
      patch.intro_duration_ms = null;
      patch.intro_bpm = null;
      patch.intro_beat_times_ms = null;
      patch.intro_match_envelope = null;
      patch.intro_active = false;
      if (session.status === "armed") {
        patch.status = "idle";
        patch.epoch = (Number(session.epoch) || 0) + 1;
      }
    }
    if (action === "preset" && isLightShowPreset(body.presetType)) {
      patch.preset_type = body.presetType as LightShowPreset;
      patch.mode = body.presetType === "beat_flash" ? "beat" : "preset";
    }
    if (action === "arm_intro") {
      if (!parseBeatTimesMs(session.intro_beat_times_ms) || !parseMatchEnvelope(session.intro_match_envelope)) {
        return NextResponse.json(
          { error: "Upload the intro song before arming the show." },
          { status: 400 }
        );
      }
      if (!beatListenerIsActive(session)) {
        return NextResponse.json(
          { error: "Turn on the beat microphone on one organizer device first." },
          { status: 400 }
        );
      }
      patch.status = "armed";
      patch.mode = "beat";
      patch.preset_type = "beat_flash";
      patch.intro_active = true;
      patch.bpm = session.intro_bpm;
      patch.beat_zero_server_ms = null;
      patch.start_server_ms = null;
      patch.epoch = (Number(session.epoch) || 0) + 1;
    }
    if (action === "intro_lock" || action === "song_started") {
      if (session.status !== "armed" || session.intro_active !== true) {
        return NextResponse.json(
          { error: "Arm the intro show before locking the song." },
          { status: 400 }
        );
      }
      if (!requireBeatMic(session, user.id, deviceId)) {
        return NextResponse.json(
          { error: "Only the beat microphone device can lock the song." },
          { status: 409 }
        );
      }
      const songStart = Number(
        action === "song_started" ? Date.now() : body.songStartServerMs
      );
      if (!Number.isFinite(songStart)) {
        return NextResponse.json({ error: "Could not lock the song start." }, { status: 400 });
      }
      const liveSession = {
        ...session,
        status: "running",
        mode: "beat",
        preset_type: "beat_flash",
        intro_active: true,
        bpm: session.intro_bpm ?? session.bpm,
        beat_zero_server_ms: Math.round(songStart),
        start_server_ms: Math.round(songStart),
      };
      const liveState = toLightShowState(campaign, liveSession);
      await broadcastLightShowState(toPublicLightShowState(campaign, liveSession)).catch(
        (err: unknown) => {
          console.error(
            "[light show intro broadcast]",
            err instanceof Error ? err.message : err
          );
        }
      );
      const { error } = await admin
        .from("light_show_sessions")
        .update({
          status: "running",
          mode: "beat",
          preset_type: "beat_flash",
          intro_active: true,
          bpm: session.intro_bpm ?? session.bpm,
          beat_zero_server_ms: Math.round(songStart),
          start_server_ms: Math.round(songStart),
          updated_by: user.id,
          updated_at: new Date().toISOString(),
        })
        .eq("payment_campaign_id", campaignId);
      if (error) throw new Error(error.message);
      return NextResponse.json(liveState);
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
      patch.intro_active = false;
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
      if (session.intro_active === true) {
        return NextResponse.json(
          { error: "This show is following the uploaded intro song." },
          { status: 409 }
        );
      }
      if (!requireBeatMic(session, user.id, deviceId)) {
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
      patch.intro_active = false;
      patch.epoch = (Number(session.epoch) || 0) + 1;
    }
    if (action === "stop") {
      patch.status = "ended";
      patch.intro_active = false;
      patch.epoch = (Number(session.epoch) || 0) + 1;
    }
    if (action === "blackout") {
      patch.status = "blackout";
      patch.intro_active = false;
      patch.epoch = (Number(session.epoch) || 0) + 1;
    }
    if (action === "idle") {
      patch.status = "idle";
      patch.intro_active = false;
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

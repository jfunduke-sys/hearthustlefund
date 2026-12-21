import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireEventCheckInAccess } from "@/lib/event-check-in-access";
import { allocateLightShowJoinCode } from "@/lib/event-tickets";
import {
  isLightShowPreset,
  parseLightShowColors,
  type LightShowPreset,
} from "@/lib/light-show";
import {
  broadcastLightShowState,
  loadLightShowCampaignById,
  loadOrCreateLightShowSession,
  toLightShowState,
} from "@/lib/light-show-server";

export const dynamic = "force-dynamic";

type ControlBody = {
  campaignId?: string;
  action?: string;
  enabled?: boolean;
  presetType?: string;
  colors?: unknown;
  bpm?: number | null;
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

    if (action === "enable" || action === "disable") {
      const enabled = action === "enable" || body.enabled === true;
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

    if (action === "preset" && isLightShowPreset(body.presetType)) {
      patch.preset_type = body.presetType as LightShowPreset;
      patch.mode = "preset";
    }
    if (action === "colors") {
      patch.colors = parseLightShowColors(body.colors);
    }
    if (action === "start") {
      patch.status = "running";
      patch.start_server_ms = Date.now() + 2500;
      patch.epoch = (Number(session.epoch) || 0) + 1;
      if (body.presetType && isLightShowPreset(body.presetType)) {
        patch.preset_type = body.presetType;
      }
      if (body.colors) patch.colors = parseLightShowColors(body.colors);
      if (body.bpm != null && Number(body.bpm) > 0) {
        patch.mode = "beat";
        patch.bpm = Math.min(180, Math.max(40, Number(body.bpm)));
        patch.beat_zero_server_ms = Date.now() + 2500;
      } else {
        patch.mode = "preset";
      }
    }
    if (action === "tap") {
      const bpm = Number(body.bpm);
      if (!Number.isFinite(bpm) || bpm < 40 || bpm > 180) {
        return NextResponse.json({ error: "Tap a steady tempo first." }, { status: 400 });
      }
      patch.mode = "beat";
      patch.bpm = bpm;
      patch.beat_zero_server_ms = Date.now();
      if (session.status !== "running") {
        patch.status = "running";
        patch.start_server_ms = Date.now() + 1500;
      }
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
    await broadcastLightShowState(state).catch((err: unknown) => {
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

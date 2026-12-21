import { createAdminClient } from "@/lib/supabase/admin";
import {
  LIGHT_SHOW_BRAND_COLORS,
  isLightShowPreset,
  isLightShowStatus,
  lightShowChannel,
  parseLightShowColors,
  type LightShowState,
} from "@/lib/light-show";
import {
  isValidPaymentCampaignJoinCode,
  normalizePaymentCampaignJoinCode,
} from "@/lib/payment-campaign-join-code";

type CampaignLightRow = {
  id: string;
  title: string;
  kind?: string | null;
  light_show_join_code?: string | null;
  light_show_enabled?: boolean | null;
  theme_primary_color?: string | null;
  theme_secondary_color?: string | null;
  theme_accent_color?: string | null;
};

type SessionRow = {
  payment_campaign_id: string;
  status: string;
  mode: string;
  preset_type: string;
  colors: unknown;
  bpm: number | null;
  beat_zero_server_ms: number | null;
  start_server_ms: number | null;
  epoch: number;
};

export async function loadLightShowCampaignByCode(
  rawCode: string
): Promise<CampaignLightRow | null> {
  const code = normalizePaymentCampaignJoinCode(rawCode);
  if (!isValidPaymentCampaignJoinCode(code)) return null;
  const admin = createAdminClient();
  const { data } = await admin
    .from("payment_campaigns")
    .select(
      "id, title, kind, light_show_join_code, light_show_enabled, theme_primary_color, theme_secondary_color, theme_accent_color"
    )
    .eq("light_show_join_code", code)
    .maybeSingle();
  if (!data || data.kind !== "event") return null;
  return data as CampaignLightRow;
}

export async function loadLightShowCampaignById(
  campaignId: string
): Promise<CampaignLightRow | null> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("payment_campaigns")
    .select(
      "id, title, kind, light_show_join_code, light_show_enabled, theme_primary_color, theme_secondary_color, theme_accent_color"
    )
    .eq("id", campaignId)
    .maybeSingle();
  if (!data || data.kind !== "event") return null;
  return data as CampaignLightRow;
}

export async function loadOrCreateLightShowSession(
  campaign: CampaignLightRow
): Promise<SessionRow> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("light_show_sessions")
    .select(
      "payment_campaign_id, status, mode, preset_type, colors, bpm, beat_zero_server_ms, start_server_ms, epoch"
    )
    .eq("payment_campaign_id", campaign.id)
    .maybeSingle();
  if (data) return data as SessionRow;

  const colors = parseLightShowColors([
    campaign.theme_primary_color || LIGHT_SHOW_BRAND_COLORS[0],
    campaign.theme_secondary_color || LIGHT_SHOW_BRAND_COLORS[1],
    campaign.theme_accent_color || LIGHT_SHOW_BRAND_COLORS[2],
  ]);
  const inserted = await admin
    .from("light_show_sessions")
    .upsert(
      {
        payment_campaign_id: campaign.id,
        status: "idle",
        mode: "preset",
        preset_type: "solid",
        colors,
      },
      { onConflict: "payment_campaign_id", ignoreDuplicates: true }
    )
    .select(
      "payment_campaign_id, status, mode, preset_type, colors, bpm, beat_zero_server_ms, start_server_ms, epoch"
    )
    .maybeSingle();
  if (inserted.data) return inserted.data as SessionRow;

  const again = await admin
    .from("light_show_sessions")
    .select(
      "payment_campaign_id, status, mode, preset_type, colors, bpm, beat_zero_server_ms, start_server_ms, epoch"
    )
    .eq("payment_campaign_id", campaign.id)
    .maybeSingle();
  if (again.data) return again.data as SessionRow;
  throw new Error(inserted.error?.message || "Could not start the light show.");
}

export function toLightShowState(
  campaign: CampaignLightRow,
  session: SessionRow
): LightShowState {
  return {
    campaignId: campaign.id,
    enabled: campaign.light_show_enabled === true,
    joinCode: campaign.light_show_join_code ?? null,
    title: campaign.title || "Event",
    status: isLightShowStatus(session.status) ? session.status : "idle",
    mode: session.mode === "beat" ? "beat" : "preset",
    presetType: isLightShowPreset(session.preset_type)
      ? session.preset_type
      : "solid",
    colors: parseLightShowColors(session.colors),
    bpm: session.bpm != null ? Number(session.bpm) : null,
    beatZeroServerMs:
      session.beat_zero_server_ms != null
        ? Number(session.beat_zero_server_ms)
        : null,
    startServerMs:
      session.start_server_ms != null ? Number(session.start_server_ms) : null,
    epoch: Number(session.epoch) || 0,
    serverMs: Date.now(),
  };
}

export async function broadcastLightShowState(state: LightShowState) {
  const admin = createAdminClient();
  const channel = admin.channel(lightShowChannel(state.campaignId));
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      void admin.removeChannel(channel);
      reject(new Error("Light show broadcast timed out."));
    }, 4000);
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        void channel
          .send({
            type: "broadcast",
            event: "state",
            payload: state,
          })
          .then(() => {
            clearTimeout(timer);
            void admin.removeChannel(channel);
            resolve();
          })
          .catch((err: unknown) => {
            clearTimeout(timer);
            void admin.removeChannel(channel);
            reject(err instanceof Error ? err : new Error("Broadcast failed."));
          });
      }
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        clearTimeout(timer);
        void admin.removeChannel(channel);
        reject(new Error("Could not broadcast the light show."));
      }
    });
  });
}

export async function publicLightShowStateForCampaign(
  campaignId: string
): Promise<{ joinCode: string; enabled: boolean } | null> {
  const campaign = await loadLightShowCampaignById(campaignId);
  if (!campaign?.light_show_join_code) return null;
  return {
    joinCode: campaign.light_show_join_code,
    enabled: campaign.light_show_enabled === true,
  };
}

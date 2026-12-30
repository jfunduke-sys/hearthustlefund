import { createAdminClient } from "@/lib/supabase/admin";
import { clearShortCache, shortCache } from "@/lib/short-cache";
import { lightShowPublicKeys, lightShowSigningKey, signLightShowOnServer } from "@/lib/light-show-keys";
import { TICKET_EVENT_COLUMNS, ticketEventInfoFromRow } from "@/lib/ticket-event-info";
import {
  BEAT_LISTENER_STALE_MS,
  LIGHT_SHOW_BRAND_COLORS,
  isBeatDeviceId,
  isLightShowStatus,
  lightShowChannel,
  normalizeLightShowPreset,
  parseLightShowColors,
  type LightShowState,
} from "@/lib/light-show";
import {
  isValidPaymentCampaignJoinCode,
  normalizePaymentCampaignJoinCode,
} from "@/lib/payment-campaign-join-code";

export type CampaignLightRow = {
  id: string;
  title: string;
  kind?: string | null;
  light_show_join_code?: string | null;
  light_show_enabled?: boolean | null;
  theme_primary_color?: string | null;
  theme_secondary_color?: string | null;
  theme_accent_color?: string | null;
  status?: string | null;
  event_date?: string | null;
  event_start_time?: string | null;
  event_finish_time?: string | null;
};

const CAMPAIGN_SELECT = `id, title, kind, light_show_join_code, light_show_enabled, theme_primary_color, theme_secondary_color, theme_accent_color, ${TICKET_EVENT_COLUMNS}`;

export function lightShowEventEnded(campaign: CampaignLightRow): boolean {
  return ticketEventInfoFromRow(campaign).eventEnded;
}

/** The saved choice is kept, so reopening the event brings the show back. */
function lightShowOn(campaign: CampaignLightRow): boolean {
  return campaign.light_show_enabled === true && !lightShowEventEnded(campaign);
}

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
  beat_listener_user_id?: string | null;
  beat_listener_device_id?: string | null;
  beat_listener_name?: string | null;
  beat_listener_role?: string | null;
  beat_listener_heartbeat_at?: string | null;
};

const SESSION_SELECT =
  "payment_campaign_id, status, mode, preset_type, colors, bpm, beat_zero_server_ms, start_server_ms, epoch, beat_listener_user_id, beat_listener_device_id, beat_listener_name, beat_listener_role, beat_listener_heartbeat_at";

export async function loadLightShowCampaignByCode(
  rawCode: string
): Promise<CampaignLightRow | null> {
  const code = normalizePaymentCampaignJoinCode(rawCode);
  if (!isValidPaymentCampaignJoinCode(code)) return null;
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("payment_campaigns")
    .select(CAMPAIGN_SELECT)
    .eq("light_show_join_code", code)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || data.kind !== "event") return null;
  return data as CampaignLightRow;
}

export async function loadLightShowCampaignById(
  campaignId: string
): Promise<CampaignLightRow | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("payment_campaigns")
    .select(CAMPAIGN_SELECT)
    .eq("id", campaignId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || data.kind !== "event") return null;
  return data as CampaignLightRow;
}

export async function loadOrCreateLightShowSession(
  campaign: CampaignLightRow
): Promise<SessionRow> {
  const session = await findOrCreateSession(campaign);
  if (!lightShowEventEnded(campaign)) return session;
  if (session.status !== "running" && !session.beat_listener_user_id) return session;
  // Stop for good, so reopening the event does not restart a sequence.
  const stopped = {
    status: "ended",
    epoch: (Number(session.epoch) || 0) + 1,
    beat_listener_user_id: null,
    beat_listener_device_id: null,
    beat_listener_name: null,
    beat_listener_role: null,
    beat_listener_heartbeat_at: null,
  };
  await createAdminClient()
    .from("light_show_sessions")
    .update({ ...stopped, updated_at: new Date().toISOString() })
    .eq("payment_campaign_id", campaign.id);
  return { ...session, ...stopped };
}

async function findOrCreateSession(
  campaign: CampaignLightRow
): Promise<SessionRow> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("light_show_sessions")
    .select(SESSION_SELECT)
    .eq("payment_campaign_id", campaign.id)
    .maybeSingle();
  if (error) throw new Error(error.message);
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
        preset_type: "hold_on",
        colors,
      },
      { onConflict: "payment_campaign_id", ignoreDuplicates: true }
    )
    .select(SESSION_SELECT)
    .maybeSingle();
  if (inserted.data) return inserted.data as SessionRow;

  const again = await admin
    .from("light_show_sessions")
    .select(SESSION_SELECT)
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
    enabled: lightShowOn(campaign),
    eventEnded: lightShowEventEnded(campaign),
    joinCode: campaign.light_show_join_code ?? null,
    title: campaign.title || "Event",
    status: isLightShowStatus(session.status) ? session.status : "idle",
    mode: session.mode === "beat" ? "beat" : "preset",
    presetType: normalizeLightShowPreset(session.preset_type),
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
    beatListenerUserId: session.beat_listener_user_id ?? null,
    beatListenerDeviceId: session.beat_listener_device_id ?? null,
    beatListenerName: session.beat_listener_name ?? null,
    beatListenerRole: session.beat_listener_role ?? null,
    beatListenerActive: beatListenerIsActive(session),
    guestCount: countLightShowGuests(campaign.id),
  };
}

export function toPublicLightShowState(
  campaign: CampaignLightRow,
  session: SessionRow
): LightShowState {
  const state = toLightShowState(campaign, session);
  return {
    campaignId: state.campaignId,
    enabled: state.enabled,
    joinCode: state.joinCode,
    title: state.title,
    status: state.status,
    mode: state.mode,
    presetType: state.presetType,
    colors: state.colors,
    bpm: state.bpm,
    beatZeroServerMs: state.beatZeroServerMs,
    startServerMs: state.startServerMs,
    epoch: state.epoch,
    serverMs: state.serverMs,
  };
}

export function beatListenerIsActive(session: {
  beat_listener_user_id?: string | null;
  beat_listener_heartbeat_at?: string | null;
}): boolean {
  if (!session.beat_listener_user_id || !session.beat_listener_heartbeat_at) {
    return false;
  }
  const beatAt = Date.parse(session.beat_listener_heartbeat_at);
  return Number.isFinite(beatAt) && Date.now() - beatAt < BEAT_LISTENER_STALE_MS;
}

export async function claimBeatListener(input: {
  campaignId: string;
  userId: string;
  deviceId: string;
  name: string;
  roleLabel: string;
}): Promise<{ ok: true } | { ok: false; holderName: string; holderRole: string }> {
  if (!isBeatDeviceId(input.deviceId)) {
    throw new Error("Missing device.");
  }
  const admin = createAdminClient();
  const session = await admin
    .from("light_show_sessions")
    .select(SESSION_SELECT)
    .eq("payment_campaign_id", input.campaignId)
    .maybeSingle();
  const row = session.data as SessionRow | null;
  if (
    row &&
    beatListenerIsActive(row) &&
    !(
      row.beat_listener_user_id === input.userId &&
      row.beat_listener_device_id === input.deviceId
    )
  ) {
    return {
      ok: false,
      holderName: row.beat_listener_name || "another organizer",
      holderRole: row.beat_listener_role || "co-organizer",
    };
  }

  const staleBefore = new Date(Date.now() - BEAT_LISTENER_STALE_MS).toISOString();
  const { data, error } = await admin
    .from("light_show_sessions")
    .update({
      beat_listener_user_id: input.userId,
      beat_listener_device_id: input.deviceId,
      beat_listener_name: input.name,
      beat_listener_role: input.roleLabel,
      beat_listener_heartbeat_at: new Date().toISOString(),
      updated_by: input.userId,
      updated_at: new Date().toISOString(),
    })
    .eq("payment_campaign_id", input.campaignId)
    .or(
      `beat_listener_heartbeat_at.is.null,beat_listener_heartbeat_at.lt."${staleBefore}",and(beat_listener_user_id.eq.${input.userId},beat_listener_device_id.eq.${input.deviceId})`
    )
    .select(SESSION_SELECT)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) {
    const again = await admin
      .from("light_show_sessions")
      .select(SESSION_SELECT)
      .eq("payment_campaign_id", input.campaignId)
      .maybeSingle();
    const holder = again.data as SessionRow | null;
    return {
      ok: false,
      holderName: holder?.beat_listener_name || "another organizer",
      holderRole: holder?.beat_listener_role || "co-organizer",
    };
  }
  return { ok: true };
}

export async function heartbeatBeatListener(input: {
  campaignId: string;
  userId: string;
  deviceId: string;
}): Promise<boolean> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("light_show_sessions")
    .update({
      beat_listener_heartbeat_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("payment_campaign_id", input.campaignId)
    .eq("beat_listener_user_id", input.userId)
    .eq("beat_listener_device_id", input.deviceId)
    .select("payment_campaign_id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  return Boolean(data);
}

export async function releaseBeatListener(input: {
  campaignId: string;
  userId: string;
  deviceId: string;
}): Promise<void> {
  const admin = createAdminClient();
  await admin
    .from("light_show_sessions")
    .update({
      beat_listener_user_id: null,
      beat_listener_device_id: null,
      beat_listener_name: null,
      beat_listener_role: null,
      beat_listener_heartbeat_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq("payment_campaign_id", input.campaignId)
    .eq("beat_listener_user_id", input.userId)
    .eq("beat_listener_device_id", input.deviceId);
}

export async function loadOrganizerBeatLabel(input: {
  userId: string;
  campaignId: string;
  paymentAccountId: string;
  role: "owner" | "co_organizer";
}): Promise<{ name: string; roleLabel: string }> {
  const admin = createAdminClient();
  const [{ data: accountMember }, { data: campaignMember }] = await Promise.all([
    admin
      .from("payment_account_members")
      .select("first_name, last_name, email")
      .eq("payment_account_id", input.paymentAccountId)
      .eq("user_id", input.userId)
      .maybeSingle(),
    admin
      .from("payment_campaign_members")
      .select("first_name, last_name, email")
      .eq("payment_campaign_id", input.campaignId)
      .eq("user_id", input.userId)
      .maybeSingle(),
  ]);
  const first =
    (campaignMember?.first_name as string | null) ||
    (accountMember?.first_name as string | null) ||
    "";
  const last =
    (campaignMember?.last_name as string | null) ||
    (accountMember?.last_name as string | null) ||
    "";
  const email =
    (campaignMember?.email as string | null) ||
    (accountMember?.email as string | null) ||
    "";
  const name = `${first} ${last}`.trim() || email || "Organizer";
  return {
    name,
    roleLabel: input.role === "owner" ? "organizer" : "co-organizer",
  };
}

async function broadcastLightShowEventRest(
  campaignId: string,
  event: string,
  payload: unknown
): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return false;
  const topic = lightShowChannel(campaignId);
  const body = JSON.stringify({
    messages: [
      {
        topic,
        event,
        payload,
      },
    ],
  });
  const res = await fetch(`${url}/realtime/v1/api/broadcast`, {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body,
    cache: "no-store",
  });
  return res.ok;
}

async function broadcastLightShowEvent(
  campaignId: string,
  event: "state" | "hit",
  unsigned: unknown
) {
  const payload = signLightShowOnServer(campaignId, event, unsigned);
  try {
    if (await broadcastLightShowEventRest(campaignId, event, payload)) return;
  } catch {
    /* fall back to the channel handshake */
  }
  const admin = createAdminClient();
  const channel = admin.channel(lightShowChannel(campaignId));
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
            event,
            payload,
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

export async function broadcastLightShowState(state: LightShowState) {
  clearShortCache("show:");
  clearShortCache(`event:${state.campaignId}`);
  await broadcastLightShowEvent(state.campaignId, "state", state);
}

export async function broadcastLightShowHit(hit: {
  campaignId: string;
  epoch: number;
  seq: number;
  playAtServerMs: number;
  pulseMs: number;
  strength: number;
}) {
  await broadcastLightShowEvent(hit.campaignId, "hit", hit);
}

export async function publicLightShowStateForCampaign(
  campaignId: string
): Promise<{ joinCode: string; enabled: boolean } | null> {
  // Ticket pages still load if this lookup fails.
  const campaign = await loadLightShowCampaignById(campaignId).catch(() => null);
  if (!campaign?.light_show_join_code) return null;
  return {
    joinCode: campaign.light_show_join_code,
    enabled: lightShowOn(campaign),
  };
}

/** Adds the beat signing key for the one device allowed to send beats. */
export function withHitSigningKey(state: LightShowState, userId: string, deviceId: string): LightShowState {
  if (!deviceId || state.beatListenerUserId !== userId || state.beatListenerDeviceId !== deviceId) return state;
  return { ...state, hitSigningKey: lightShowSigningKey(state.campaignId, "hit") };
}

/** One shared read serves every guest polling the same show. */
export function loadSharedLightShow(by: "id" | "code", value: string) {
  return shortCache(`show:${by}:${value}`, 2000, async () => {
    const campaign = by === "id" ? await loadLightShowCampaignById(value) : await loadLightShowCampaignByCode(value);
    if (!campaign) return null;
    const open = lightShowOn(campaign);
    const ended = lightShowEventEnded(campaign);
    if (ended) await loadOrCreateLightShowSession(campaign).catch(() => undefined);
    const state = open
      ? { ...toPublicLightShowState(campaign, await loadOrCreateLightShowSession(campaign)), verifyKeys: lightShowPublicKeys(campaign.id) }
      : null;
    return { campaignId: campaign.id, ended, state };
  });
}

const GUEST_TTL_MS = 30000;
const guestStore = globalThis as typeof globalThis & { __hhShowGuests?: Map<string, Map<string, number>> };
const guests: Map<string, Map<string, number>> = (guestStore.__hhShowGuests ??= new Map());

export function noteLightShowGuest(campaignId: string, guestId: string): void {
  let seen = guests.get(campaignId);
  if (!seen) guests.set(campaignId, (seen = new Map()));
  if (seen.size < 20000 || seen.has(guestId)) seen.set(guestId, Date.now());
}

export function countLightShowGuests(campaignId: string): number {
  const seen = guests.get(campaignId);
  if (!seen) return 0;
  const cutoff = Date.now() - GUEST_TTL_MS;
  seen.forEach((at, id) => {
    if (at < cutoff) seen.delete(id);
  });
  return seen.size;
}

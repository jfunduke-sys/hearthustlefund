export const LIGHT_SHOW_BRAND_COLORS = ["#C0392B", "#1A1A2E", "#F39C12"] as const;

export type LightShowStatus = "idle" | "running" | "paused" | "blackout" | "ended";
export type LightShowMode = "preset" | "beat";
export type LightShowPreset =
  | "hold_on"
  | "slow_blink"
  | "medium_blink"
  | "quick_blink"
  | "beat_flash"
  | "heartbeat";

export type LightShowState = {
  campaignId: string;
  enabled: boolean;
  joinCode: string | null;
  title: string;
  status: LightShowStatus;
  mode: LightShowMode;
  presetType: LightShowPreset;
  colors: string[];
  bpm: number | null;
  beatZeroServerMs: number | null;
  startServerMs: number | null;
  epoch: number;
  serverMs: number;
  beatListenerUserId?: string | null;
  beatListenerDeviceId?: string | null;
  beatListenerName?: string | null;
  beatListenerRole?: string | null;
  beatListenerActive?: boolean;
};

export const BEAT_LISTENER_STALE_MS = 10000;

export function isBeatDeviceId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9._:-]{8,80}$/.test(value);
}

export const LIGHT_SHOW_PRESETS: Array<{
  id: LightShowPreset;
  label: string;
  hint: string;
}> = [
  { id: "hold_on", label: "Hold On", hint: "Flash stays lit" },
  { id: "slow_blink", label: "Slow Blink", hint: "One long flash each second" },
  { id: "medium_blink", label: "Medium Blink", hint: "Two even flashes each second" },
  { id: "quick_blink", label: "Quick Blink", hint: "Fastest safe flash, three each second" },
  { id: "beat_flash", label: "Beat Flash", hint: "Flashes on each kick the listening device hears" },
  { id: "heartbeat", label: "Heartbeat", hint: "Thump-thump, then a longer pause" },
];

export const TORCH_MAX_HZ = 3;
export const FLASH_WINDOW_MS = 1000;
export const FLASH_MAX_PER_WINDOW = 3;
export const TORCH_MIN_PULSE_MS = 90;
export const BEAT_FLASH_PULSE_MS = 140;
export const BEAT_FLASH_MAX_BPM = Math.floor(TORCH_MAX_HZ * 60);
export const LIVE_HIT_SYNC_LEAD_MS = 220;
export const LIVE_HIT_MIN_GAP_MS = 280;
export const LIVE_HIT_STALE_MS = 1100;

export type BeatSensitivity = "low" | "medium" | "high";

export type LightShowHitEvent = {
  campaignId: string;
  epoch: number;
  seq: number;
  playAtServerMs: number;
  pulseMs: number;
  strength: number;
};

export function isBeatSensitivity(value: unknown): value is BeatSensitivity {
  return value === "low" || value === "medium" || value === "high";
}

export function parseLightShowHit(raw: unknown): LightShowHitEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const hit = raw as Partial<LightShowHitEvent>;
  const campaignId = String(hit.campaignId ?? "").trim();
  const epoch = Number(hit.epoch);
  const seq = Number(hit.seq);
  const playAtServerMs = Number(hit.playAtServerMs);
  const pulseMs = Number(hit.pulseMs);
  const strength = Number(hit.strength);
  if (!campaignId) return null;
  if (!Number.isFinite(epoch) || !Number.isFinite(seq)) return null;
  if (!Number.isFinite(playAtServerMs) || !Number.isFinite(pulseMs)) return null;
  return {
    campaignId,
    epoch,
    seq,
    playAtServerMs,
    pulseMs: Math.min(220, Math.max(90, pulseMs)),
    strength: Number.isFinite(strength) ? Math.max(0, Math.min(1, strength)) : 0,
  };
}

export function normalizeHexColor(raw: unknown, fallback: string): string {
  const text = String(raw ?? "").trim();
  const hex = text.startsWith("#") ? text : `#${text}`;
  return /^#[0-9A-Fa-f]{6}$/.test(hex) ? hex.toUpperCase() : fallback;
}

export function parseLightShowColors(raw: unknown): string[] {
  const fallback = [...LIGHT_SHOW_BRAND_COLORS];
  if (!Array.isArray(raw) || raw.length === 0) return fallback;
  return raw
    .slice(0, 6)
    .map((c, i) => normalizeHexColor(c, fallback[i % fallback.length]!));
}

export function lightShowChannel(campaignId: string): string {
  return `light-show:${campaignId}`;
}

export function normalizeLightShowPreset(value: unknown): LightShowPreset {
  if (value === "solid" || value === "pulse") return "hold_on";
  if (value === "slow_flash" || value === "wave") return "slow_blink";
  if (value === "quick_flash") return "quick_blink";
  if (value === "double_blink") return "heartbeat";
  if (isLightShowPreset(value)) return value;
  return "hold_on";
}

export function isLightShowPreset(value: unknown): value is LightShowPreset {
  return (
    value === "hold_on" ||
    value === "slow_blink" ||
    value === "medium_blink" ||
    value === "quick_blink" ||
    value === "beat_flash" ||
    value === "heartbeat"
  );
}

export function isLightShowStatus(value: unknown): value is LightShowStatus {
  return (
    value === "idle" ||
    value === "running" ||
    value === "paused" ||
    value === "blackout" ||
    value === "ended"
  );
}

function cycleOn(t: number, onMs: number, offMs: number): boolean {
  const cycle = onMs + offMs;
  if (cycle <= 0) return false;
  return t % cycle < onMs;
}

function pulseTrain(t: number, pulses: Array<[number, number]>, cycleMs: number): boolean {
  const phase = ((t % cycleMs) + cycleMs) % cycleMs;
  return pulses.some(([start, end]) => phase >= start && phase < end);
}

/** Flashlight is on or off. Patterns stay at or under 3 flashes per second. */
export function flashlightShouldBeOn(
  state: Pick<
    LightShowState,
    "status" | "presetType" | "mode" | "bpm" | "beatZeroServerMs" | "startServerMs"
  >,
  nowServerMs: number
): boolean {
  if (state.status !== "running") return false;
  const start = state.startServerMs ?? nowServerMs;
  if (nowServerMs < start) return false;
  const t = nowServerMs - start;
  const preset = normalizeLightShowPreset(state.presetType);

  if (preset === "hold_on") return true;
  if (preset === "slow_blink") return cycleOn(t, 420, 580);
  if (preset === "medium_blink") return cycleOn(t, 180, 320);
  if (preset === "quick_blink") return cycleOn(t, 110, 230);
  if (preset === "heartbeat") {
    return pulseTrain(t, [
      [0, 100],
      [190, 340],
    ], 1200);
  }

  return false;
}

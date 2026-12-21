export const LIGHT_SHOW_BRAND_COLORS = ["#C0392B", "#1A1A2E", "#F39C12"] as const;

export type LightShowStatus = "idle" | "running" | "paused" | "blackout" | "ended";
export type LightShowMode = "preset" | "beat";
export type LightShowPreset =
  | "hold_on"
  | "slow_blink"
  | "medium_blink"
  | "quick_blink"
  | "beat_flash"
  | "double_blink"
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
  { id: "slow_blink", label: "Slow Blink", hint: "About 1 flash per second" },
  { id: "medium_blink", label: "Medium Blink", hint: "About 2 flashes per second" },
  { id: "quick_blink", label: "Quick Blink", hint: "Capped at 2.8 flashes per second" },
  { id: "beat_flash", label: "Beat Flash", hint: "One flash per beat from the organizer device" },
  { id: "double_blink", label: "Double Blink", hint: "Two short flashes, then a rest" },
  { id: "heartbeat", label: "Heartbeat", hint: "Short-short, pause, repeat" },
];

export const TORCH_MAX_HZ = 2.8;
export const TORCH_MIN_MS = 1000 / TORCH_MAX_HZ;
export const BEAT_FLASH_MAX_BPM = Math.floor(TORCH_MAX_HZ * 60);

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
    value === "double_blink" ||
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

/** Flashlight is on or off. Patterns stay at or under 2.8 Hz. */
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
  if (preset === "slow_blink") return cycleOn(t, 500, 500);
  if (preset === "medium_blink") return cycleOn(t, 250, 250);
  if (preset === "quick_blink") return cycleOn(t, TORCH_MIN_MS / 2, TORCH_MIN_MS / 2);
  if (preset === "double_blink") {
    const phase = t % 1000;
    return phase < 120 || (phase >= 240 && phase < 360);
  }
  if (preset === "heartbeat") {
    const phase = t % 1120;
    return phase < 140 || (phase >= 280 && phase < 420);
  }

  const bpm = state.bpm != null ? Number(state.bpm) : 0;
  const beatZero = state.beatZeroServerMs;
  if (!bpm || beatZero == null) return cycleOn(t, 500, 500);
  const safeBpm = Math.min(BEAT_FLASH_MAX_BPM, Math.max(40, bpm));
  const beatMs = 60000 / safeBpm;
  const phase = ((nowServerMs - beatZero) % beatMs + beatMs) % beatMs;
  return phase < Math.min(beatMs * 0.4, beatMs - 40);
}

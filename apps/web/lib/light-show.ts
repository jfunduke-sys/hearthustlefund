export const LIGHT_SHOW_BRAND_COLORS = ["#C0392B", "#1A1A2E", "#F39C12"] as const;

export type LightShowStatus = "idle" | "running" | "paused" | "blackout" | "ended";
export type LightShowMode = "preset" | "beat";
export type LightShowPreset =
  | "solid"
  | "slow_flash"
  | "quick_flash"
  | "pulse"
  | "wave";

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
};

export const LIGHT_SHOW_PRESETS: Array<{
  id: LightShowPreset;
  label: string;
  hint: string;
}> = [
  { id: "solid", label: "Solid", hint: "Hold school colors" },
  { id: "slow_flash", label: "Slow flash", hint: "About 1 flash per second" },
  { id: "quick_flash", label: "Quick flash", hint: "Capped at 3 flashes per second" },
  { id: "pulse", label: "Pulse", hint: "Soft school-color pulse" },
  { id: "wave", label: "Color wave", hint: "Cycle through the palette" },
];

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

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const n = normalizeHexColor(hex, "#1A1A2E").slice(1);
  return {
    r: parseInt(n.slice(0, 2), 16),
    g: parseInt(n.slice(2, 4), 16),
    b: parseInt(n.slice(4, 6), 16),
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const to = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`.toUpperCase();
}

/** Block saturated red strobes. */
export function clampShowColor(hex: string, flashing: boolean): string {
  const { r, g, b } = hexToRgb(hex);
  if (!flashing) return rgbToHex(r, g, b);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max === 0 ? 0 : (max - min) / max;
  const reddish = r > 160 && r > g + 40 && r > b + 40;
  if (reddish && sat > 0.55) {
    return rgbToHex(r * 0.55 + 40, g * 0.7 + 20, b * 0.7 + 20);
  }
  return rgbToHex(r, g, b);
}

export function lightShowChannel(campaignId: string): string {
  return `light-show:${campaignId}`;
}

export function isLightShowPreset(value: unknown): value is LightShowPreset {
  return (
    value === "solid" ||
    value === "slow_flash" ||
    value === "quick_flash" ||
    value === "pulse" ||
    value === "wave"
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

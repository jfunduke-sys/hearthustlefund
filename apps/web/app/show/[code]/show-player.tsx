"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  clampShowColor,
  hexToRgb,
  lightShowChannel,
  rgbToHex,
  type LightShowState,
} from "@/lib/light-show";

const SCREEN_MIN_MS = 1000 / 3;
const TORCH_MIN_MS = 1000 / 2.8;

async function syncClockOffset(): Promise<number> {
  let bestRtt = Number.POSITIVE_INFINITY;
  let offset = 0;
  for (let i = 0; i < 6; i++) {
    const t0 = Date.now();
    const res = await fetch("/api/time", { cache: "no-store" });
    const data = (await res.json()) as { serverMs?: number };
    const t1 = Date.now();
    const rtt = t1 - t0;
    if (typeof data.serverMs === "number" && rtt < bestRtt) {
      bestRtt = rtt;
      offset = data.serverMs - (t0 + rtt / 2);
    }
  }
  return offset;
}

function mix(a: string, b: string, t: number): string {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return rgbToHex(
    A.r + (B.r - A.r) * t,
    A.g + (B.g - A.g) * t,
    A.b + (B.b - A.b) * t
  );
}

export default function ShowPlayer({ code }: { code: string }) {
  const [phase, setPhase] = useState<"notice" | "live" | "stopped">("notice");
  const [wantTorch, setWantTorch] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [title, setTitle] = useState("Light show");
  const stateRef = useRef<LightShowState | null>(null);
  const offsetRef = useRef(0);
  const torchTrackRef = useRef<MediaStreamTrack | null>(null);
  const torchOnRef = useRef(false);
  const lastScreenFlipRef = useRef(0);
  const lastTorchFlipRef = useRef(0);
  const lastScreenColorRef = useRef("#000000");
  const wakeRef = useRef<WakeLockSentinel | null>(null);
  const rafRef = useRef<number | null>(null);
  const screenRef = useRef<HTMLDivElement>(null);

  const stopHardware = useCallback(() => {
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    const track = torchTrackRef.current;
    if (track) {
      void track
        .applyConstraints({
          advanced: [{ torch: false } as MediaTrackConstraintSet],
        })
        .catch(() => undefined);
      track.stop();
    }
    torchTrackRef.current = null;
    torchOnRef.current = false;
    void wakeRef.current?.release().catch(() => undefined);
    wakeRef.current = null;
  }, []);

  const applyTorch = useCallback(async (on: boolean) => {
    const track = torchTrackRef.current;
    if (!track) return;
    const now = Date.now();
    if (now - lastTorchFlipRef.current < TORCH_MIN_MS && on !== torchOnRef.current) {
      return;
    }
    try {
      await track.applyConstraints({
        advanced: [{ torch: on } as MediaTrackConstraintSet],
      });
      torchOnRef.current = on;
      lastTorchFlipRef.current = now;
    } catch {
      /* screen colors still run */
    }
  }, []);

  const paint = useCallback(() => {
    const state = stateRef.current;
    const el = screenRef.current;
    if (!state || !el) {
      rafRef.current = requestAnimationFrame(paint);
      return;
    }
    const now = Date.now() + offsetRef.current;
    let color = "#000000";
    let flashing = false;
    let torchOn = false;

    if (state.status === "blackout" || state.status === "ended" || state.status === "idle") {
      color = "#000000";
    } else if (state.status === "running") {
      const start = state.startServerMs ?? now;
      if (now < start) {
        color = "#111111";
      } else {
        const t = now - start;
        const palette = state.colors.length ? state.colors : ["#C0392B", "#1A1A2E", "#F39C12"];
        if (state.mode === "beat" && state.bpm && state.beatZeroServerMs) {
          const beatMs = 60000 / state.bpm;
          const phaseBeat = ((now - state.beatZeroServerMs) % beatMs) / beatMs;
          const idx = Math.floor((now - state.beatZeroServerMs) / beatMs) % palette.length;
          color = palette[(idx + palette.length) % palette.length]!;
          flashing = phaseBeat < 0.45;
          torchOn = flashing;
          if (!flashing) color = "#050505";
        } else if (state.presetType === "solid") {
          color = palette[0]!;
        } else if (state.presetType === "slow_flash") {
          flashing = Math.floor(t / 500) % 2 === 0;
          color = flashing ? palette[0]! : "#050505";
          torchOn = flashing;
        } else if (state.presetType === "quick_flash") {
          flashing = Math.floor(t / SCREEN_MIN_MS) % 2 === 0;
          color = flashing ? palette[0]! : "#050505";
          torchOn = Math.floor(t / TORCH_MIN_MS) % 2 === 0;
        } else if (state.presetType === "pulse") {
          const wave = (Math.sin(t / 700) + 1) / 2;
          color = mix("#050505", palette[0]!, 0.25 + wave * 0.75);
        } else {
          const cycle = (t / 1800) % palette.length;
          const i = Math.floor(cycle);
          color = mix(palette[i]!, palette[(i + 1) % palette.length]!, cycle - i);
        }
      }
    }

    const safe = clampShowColor(color, flashing);
    if (safe !== lastScreenColorRef.current) {
      const elapsed = Date.now() - lastScreenFlipRef.current;
      if (!flashing || elapsed >= SCREEN_MIN_MS) {
        el.style.background = safe;
        lastScreenColorRef.current = safe;
        lastScreenFlipRef.current = Date.now();
      }
    }
    if (wantTorch) void applyTorch(torchOn && state.status === "running");
    rafRef.current = requestAnimationFrame(paint);
  }, [applyTorch, wantTorch]);

  const join = useCallback(
    async (withTorch: boolean) => {
      setErr(null);
      try {
        const res = await fetch(`/api/public/light-show/${encodeURIComponent(code)}`, {
          cache: "no-store",
        });
        const data = (await res.json().catch(() => ({}))) as LightShowState & {
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || "Could not join the show.");
        stateRef.current = data;
        setTitle(data.title);
        offsetRef.current = await syncClockOffset();
        if (withTorch) {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: "environment" },
            audio: false,
          });
          const track = stream.getVideoTracks()[0] ?? null;
          const caps = track?.getCapabilities?.() as { torch?: boolean } | undefined;
          if (track && caps?.torch) {
            torchTrackRef.current = track;
            setWantTorch(true);
          } else {
            stream.getTracks().forEach((t) => t.stop());
            setWantTorch(false);
          }
        }
        try {
          wakeRef.current = (await navigator.wakeLock?.request("screen")) ?? null;
        } catch {
          /* optional */
        }
        setPhase("live");
      } catch (e: unknown) {
        setErr(e instanceof Error ? e.message : "Could not join the show.");
      }
    },
    [code]
  );

  useEffect(() => {
    if (phase !== "live") return;
    const supabase = createClient();
    const campaignId = stateRef.current?.campaignId;
    if (!campaignId) return;
    const channel = supabase
      .channel(lightShowChannel(campaignId))
      .on("broadcast", { event: "state" }, ({ payload }) => {
        stateRef.current = payload as LightShowState;
      })
      .subscribe();

    const poll = window.setInterval(() => {
      void fetch(`/api/public/light-show/${encodeURIComponent(code)}`, {
        cache: "no-store",
      })
        .then((res) => res.json())
        .then((data: LightShowState) => {
          if (data?.campaignId) stateRef.current = data;
        })
        .catch(() => undefined);
    }, 4000);

    const resync = () => {
      void syncClockOffset().then((offset) => {
        offsetRef.current = offset;
      });
      void navigator.wakeLock?.request("screen").then((lock) => {
        wakeRef.current = lock;
      }).catch(() => undefined);
    };
    const clock = window.setInterval(resync, 60000);
    document.addEventListener("visibilitychange", resync);
    rafRef.current = requestAnimationFrame(paint);

    const halt = () => stopHardware();
    window.addEventListener("pagehide", halt);
    window.addEventListener("beforeunload", halt);

    return () => {
      window.clearInterval(poll);
      window.clearInterval(clock);
      document.removeEventListener("visibilitychange", resync);
      window.removeEventListener("pagehide", halt);
      window.removeEventListener("beforeunload", halt);
      void supabase.removeChannel(channel);
      stopHardware();
    };
  }, [code, paint, phase, stopHardware]);

  if (phase !== "live") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 text-white">
        <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 text-slate-900">
          <p className="text-xs font-semibold uppercase tracking-widest text-hh-primary">
            Crowd light show
          </p>
          <h1 className="text-2xl font-extrabold text-hh-dark">{title}</h1>
          <p className="text-sm text-slate-700">
            This page flashes colors. If you have photosensitive epilepsy or are
            sensitive to flashing lights, do not join.
          </p>
          <p className="text-sm text-slate-600">
            No login and no microphone. Screen colors work in every browser.
          </p>
          {phase === "stopped" ? (
            <p className="text-sm font-semibold text-slate-800">
              Lights are off. You can join again if the show is still open.
            </p>
          ) : null}
          <button
            type="button"
            className="w-full rounded-md bg-hh-primary px-4 py-3 text-sm font-semibold text-white"
            onClick={() => void join(false)}
          >
            Join with Screen Colors
          </button>
          <button
            type="button"
            className="w-full rounded-md border border-slate-300 px-4 py-3 text-sm font-semibold"
            onClick={() => void join(true)}
          >
            Join with Phone Flashlight + Screen
          </button>
          <p className="text-xs text-slate-500">
            To blink your phone&apos;s flashlight, your browser will ask for
            permission to use the camera. Heart & Hustle only uses this to turn
            the flashlight on and off. No photos or video are viewed, recorded,
            saved, or uploaded. You can choose Screen colors only instead, and
            closing this page or tapping Stop turns the flashlight and camera
            access off right away.
          </p>
          {err ? <p className="text-sm text-red-600">{err}</p> : null}
        </div>
      </div>
    );
  }

  return (
    <div ref={screenRef} className="relative min-h-screen bg-black">
      <button
        type="button"
        className="absolute bottom-6 left-1/2 -translate-x-1/2 rounded-full bg-white/90 px-6 py-3 text-sm font-bold text-slate-900"
        onClick={() => {
          stopHardware();
          setPhase("stopped");
        }}
      >
        Stop / Exit
      </button>
    </div>
  );
}

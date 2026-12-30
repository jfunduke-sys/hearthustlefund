"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  FLASH_MAX_PER_WINDOW,
  FLASH_WINDOW_MS,
  TORCH_MIN_PULSE_MS,
  flashlightShouldBeOn,
  lightShowChannel,
  liveHitShouldFlash,
  normalizeLightShowPreset,
  parseLightShowHit,
  syncLightShowClockOffset,
  type LightShowState,
} from "@/lib/light-show";

export default function ShowPlayer({ code }: { code: string }) {
  const [phase, setPhase] = useState<"notice" | "live" | "stopped" | "declined">(
    "notice"
  );
  const [err, setErr] = useState<string | null>(null);
  const [title, setTitle] = useState("Light show");
  const [waiting, setWaiting] = useState(true);
  const stateRef = useRef<LightShowState | null>(null);
  const offsetRef = useRef(0);
  const torchTrackRef = useRef<MediaStreamTrack | null>(null);
  const torchOnRef = useRef(false);
  const torchBusyRef = useRef(false);
  const lastTorchOnRef = useRef(0);
  const recentFlashOnsRef = useRef<number[]>([]);
  const wakeRef = useRef<WakeLockSentinel | null>(null);
  const rafRef = useRef<number | null>(null);
  const waitingRef = useRef(true);
  const hitQueueRef = useRef<Array<{ start: number; end: number }>>([]);
  const lastHitSeqRef = useRef(0);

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
    torchBusyRef.current = false;
    recentFlashOnsRef.current = [];
    void wakeRef.current?.release().catch(() => undefined);
    wakeRef.current = null;
  }, []);

  const applyTorch = useCallback(async (on: boolean, forceOff = false) => {
    const track = torchTrackRef.current;
    if (!track || torchBusyRef.current) return;
    if (on === torchOnRef.current) return;
    const now = Date.now();
    if (on) {
      recentFlashOnsRef.current = recentFlashOnsRef.current.filter(
        (started) => now - started < FLASH_WINDOW_MS
      );
      if (recentFlashOnsRef.current.length >= FLASH_MAX_PER_WINDOW) return;
    } else if (
      !forceOff &&
      torchOnRef.current &&
      now - lastTorchOnRef.current < TORCH_MIN_PULSE_MS
    ) {
      return;
    }
    torchBusyRef.current = true;
    try {
      await track.applyConstraints({
        advanced: [{ torch: on } as MediaTrackConstraintSet],
      });
      torchOnRef.current = on;
      if (on) {
        lastTorchOnRef.current = now;
        recentFlashOnsRef.current.push(now);
      }
    } catch {
      /* keep waiting */
    } finally {
      torchBusyRef.current = false;
    }
  }, []);

  const paint = useCallback(() => {
    const state = stateRef.current;
    if (!state) {
      rafRef.current = requestAnimationFrame(paint);
      return;
    }
    const now = Date.now() + offsetRef.current;
    const started = state.status === "running" && now >= (state.startServerMs ?? now);
    let on = flashlightShouldBeOn(state, now);
    if (normalizeLightShowPreset(state.presetType) === "beat_flash") {
      hitQueueRef.current = hitQueueRef.current.filter((hit) => now < hit.end);
      const hit = hitQueueRef.current.find(
        (item) => now >= item.start && now < item.end
      );
      on = Boolean(started && hit);
    }
    const nextWaiting = !started;
    if (nextWaiting !== waitingRef.current) {
      waitingRef.current = nextWaiting;
      setWaiting(nextWaiting);
    }
    void applyTorch(on, !on && state.status !== "running");
    rafRef.current = requestAnimationFrame(paint);
  }, [applyTorch]);

  const join = useCallback(async () => {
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
      offsetRef.current = await syncLightShowClockOffset();

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      const track = stream.getVideoTracks()[0] ?? null;
      const caps = track?.getCapabilities?.() as { torch?: boolean } | undefined;
      if (!track || !caps?.torch) {
        stream.getTracks().forEach((t) => t.stop());
        throw new Error(
          "This browser cannot control the flashlight. Open the ticket link in Safari or Chrome, then join again."
        );
      }
      torchTrackRef.current = track;
      try {
        wakeRef.current = (await navigator.wakeLock?.request("screen")) ?? null;
      } catch {
        /* optional */
      }
      setPhase("live");
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Could not join the show.");
    }
  }, [code]);

  useEffect(() => {
    if (phase !== "live") return;
    const supabase = createClient();
    const campaignId = stateRef.current?.campaignId;
    if (!campaignId) return;
    let lastBroadcastAt = 0;
    const channel = supabase
      .channel(lightShowChannel(campaignId))
      .on("broadcast", { event: "state" }, ({ payload }) => {
        lastBroadcastAt = Date.now();
        const next = payload as LightShowState;
        const current = stateRef.current;
        if (!current || next.epoch !== current.epoch || next.status !== "running") {
          hitQueueRef.current = [];
          lastHitSeqRef.current = 0;
        }
        stateRef.current = next;
      })
      .on("broadcast", { event: "hit" }, ({ payload }) => {
        const hit = parseLightShowHit(payload);
        const state = stateRef.current;
        if (!hit || !state) return;
        if (hit.campaignId !== state.campaignId) return;
        if (hit.epoch !== state.epoch) return;
        if (state.status !== "running") return;
        if (hit.seq && hit.seq <= lastHitSeqRef.current) return;
        const now = Date.now() + offsetRef.current;
        if (!liveHitShouldFlash(now, hit.playAtServerMs)) return;
        lastHitSeqRef.current = hit.seq;
        const start = now >= hit.playAtServerMs ? now : hit.playAtServerMs;
        hitQueueRef.current = [
          ...hitQueueRef.current.filter((item) => now < item.end),
          { start, end: start + Math.max(hit.pulseMs, 110) },
        ].slice(-4);
      })
      .subscribe();

    const poll = window.setInterval(() => {
      void fetch(`/api/public/light-show/${encodeURIComponent(code)}`, {
        cache: "no-store",
      })
        .then(async (res) => {
          if (res.status === 403 || res.status === 404) {
            const body = (await res.json().catch(() => ({}))) as { error?: string; eventEnded?: boolean };
            if (body.eventEnded || code.startsWith("pass-")) {
              setErr(body.error || "This pass can no longer join the show.");
              setPhase("notice");
            }
            return null;
          }
          return res.json();
        })
        .then((data: LightShowState | null) => {
          if (!data?.campaignId) return;
          const current = stateRef.current;
          if (
            current &&
            Date.now() - lastBroadcastAt < 2500 &&
            data.epoch === current.epoch
          ) {
            return;
          }
          if (!current || data.epoch !== current.epoch || data.status !== "running") {
            hitQueueRef.current = [];
            lastHitSeqRef.current = 0;
          }
          stateRef.current = data;
        })
        .catch(() => undefined);
    }, 4000);

    const resync = () => {
      void syncLightShowClockOffset().then((offset) => {
        offsetRef.current = offset;
      });
      void navigator.wakeLock
        ?.request("screen")
        .then((lock) => {
          wakeRef.current = lock;
        })
        .catch(() => undefined);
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
            Flashlight show
          </p>
          <h1 className="text-2xl font-extrabold text-hh-dark">{title}</h1>
          <p className="text-sm text-slate-700">
            This show flashes the phone flashlight. If you have photosensitive
            epilepsy, seizures, or are sensitive to flashing lights, do not join.
          </p>
          <p className="text-sm text-slate-600">
            Join once and keep this page open. Every flashlight sequence for this
            event runs on this same link. Hold up your phone when the announcer
            asks.
          </p>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-left text-[11px] leading-4 text-slate-600">
            <p className="font-semibold text-slate-800">Flashing lights agreement</p>
            <p className="mt-1">
              By tapping I Agree - Join Show, you confirm that you have read this
              warning. This show uses flashing phone lights. Flashing lights can
              trigger seizures or other harm in people with photosensitive
              epilepsy or light sensitivity. If you have seizures, epilepsy, or
              sensitivity to flashing lights, do not join. You join at your own
              risk. Heart & Hustle, the event organizer, and the school or
              organization are not responsible for any injury, seizure, or other
              harm caused by the flashing lights. If you do not agree, do not
              join.
            </p>
          </div>
          {phase === "stopped" ? (
            <p className="text-sm font-semibold text-slate-800">
              Flashlight is off. You can join again if the show is still open.
            </p>
          ) : null}
          {phase === "declined" ? (
            <p className="text-sm font-semibold text-slate-800">
              You did not join the flashlight show.
            </p>
          ) : (
            <>
              <button
                type="button"
                className="w-full rounded-md bg-hh-primary px-4 py-3 text-sm font-semibold text-white"
                onClick={() => void join()}
              >
                I Agree - Join Show
              </button>
              <button
                type="button"
                className="w-full text-center text-xs font-medium text-red-600 underline"
                onClick={() => {
                  setErr(null);
                  setPhase("declined");
                }}
              >
                Don&apos;t Agree - Don&apos;t Join
              </button>
            </>
          )}
          <p className="text-xs text-slate-500">
            Your browser will ask for permission to use the camera. Heart &
            Hustle only uses this to turn the flashlight on and off. No photos or
            video are viewed, recorded, saved, or uploaded. Closing this page or
            tapping Stop turns the flashlight and camera access off right away.
            Open this link in Safari or Chrome.
          </p>
          {err ? <p className="text-sm text-red-600">{err}</p> : null}
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-black px-6 text-center text-white">
      <p className="text-sm uppercase tracking-[0.2em] text-white/60">{title}</p>
      <p className="mt-4 text-2xl font-bold">
        {waiting ? "Hold up your phone and wait" : "Flashlight show is running"}
      </p>
      <p className="mt-3 max-w-sm text-sm text-white/70">
        Keep this page open. The next sequence will use this same link.
      </p>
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

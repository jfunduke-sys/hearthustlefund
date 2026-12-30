"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  FLASH_MAX_PER_WINDOW,
  FLASH_WINDOW_MS,
  TORCH_MIN_PULSE_MS,
  flashlightShouldBeOn,
  isNewerLightShowState,
  lightShowChannel,
  lightShowPollDelay,
  liveHitShouldFlash,
  normalizeLightShowPreset,
  parseLightShowHit,
  syncLightShowClockOffset,
  type LightShowState,
} from "@/lib/light-show";
import { importLightShowPublicKey, openLightShowMessage } from "@/lib/light-show-signing";

const UNSUPPORTED =
  "This browser cannot control the flashlight. Open the ticket link in Safari or Chrome, then join again.";

async function openTorch(): Promise<MediaStreamTrack> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error(UNSUPPORTED);
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
      audio: false,
    });
  } catch (e: unknown) {
    const name = (e as { name?: string } | null)?.name;
    if (name === "NotAllowedError" || name === "SecurityError") {
      throw new Error("Camera access is blocked. Allow the camera for this site in your browser settings, then join again.");
    }
    if (name === "NotReadableError") {
      throw new Error("Another app is using the camera. Close it, then join again.");
    }
    throw new Error(UNSUPPORTED);
  }
  const track = stream.getVideoTracks()[0] ?? null;
  const caps = track?.getCapabilities?.() as { torch?: boolean } | undefined;
  if (!track || !caps?.torch) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error(UNSUPPORTED);
  }
  return track;
}

export default function ShowPlayer({ code }: { code: string }) {
  const [phase, setPhase] = useState<"notice" | "live" | "stopped" | "declined">(
    "notice"
  );
  const [err, setErr] = useState<string | null>(null);
  const [title, setTitle] = useState("Light show");
  const [waiting, setWaiting] = useState(true);
  const [joining, setJoining] = useState(false);
  const [torchLost, setTorchLost] = useState(false);
  const joiningRef = useRef(false);
  const guestRef = useRef("");
  const stateRef = useRef<LightShowState | null>(null);
  const offsetRef = useRef(0);
  const torchTrackRef = useRef<MediaStreamTrack | null>(null);
  const torchOnRef = useRef(false);
  const torchBusyRef = useRef(false);
  const torchFailsRef = useRef(0);
  const recoveringRef = useRef(false);
  const lastTorchOnRef = useRef(0);
  const recentFlashOnsRef = useRef<number[]>([]);
  const wakeRef = useRef<WakeLockSentinel | null>(null);
  const rafRef = useRef<number | null>(null);
  const waitingRef = useRef(true);
  const hitQueueRef = useRef<Array<{ start: number; end: number }>>([]);
  const lastHitSeqRef = useRef(0);

  const stateUrl = useCallback(() => {
    if (!guestRef.current) {
      guestRef.current = `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    }
    return `/api/public/light-show/${encodeURIComponent(code)}?g=${guestRef.current}`;
  }, [code]);

  const keepAwake = useCallback(async () => {
    if (wakeRef.current && !wakeRef.current.released) return;
    try {
      wakeRef.current = (await navigator.wakeLock?.request("screen")) ?? null;
    } catch {
      /* optional */
    }
  }, []);

  const attachTorch = useCallback((track: MediaStreamTrack) => {
    torchTrackRef.current = track;
    torchOnRef.current = false;
    torchBusyRef.current = false;
    torchFailsRef.current = 0;
    setTorchLost(false);
    track.addEventListener("ended", () => {
      if (torchTrackRef.current === track) setTorchLost(true);
    });
  }, []);

  /** Phones can drop the camera after a lock screen or an app switch. */
  const recoverTorch = useCallback(async () => {
    const old = torchTrackRef.current;
    if (!old || recoveringRef.current) return;
    recoveringRef.current = true;
    old.stop();
    try {
      const track = await openTorch();
      if (torchTrackRef.current !== old) {
        track.stop();
        return;
      }
      attachTorch(track);
      void keepAwake();
    } catch {
      if (torchTrackRef.current === old) setTorchLost(true);
    } finally {
      recoveringRef.current = false;
    }
  }, [attachTorch, keepAwake]);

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
    if (!track || torchBusyRef.current || track.readyState === "ended") return;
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
      if (torchTrackRef.current !== track) return;
      torchOnRef.current = on;
      torchFailsRef.current = 0;
      if (on) {
        lastTorchOnRef.current = now;
        recentFlashOnsRef.current.push(now);
      }
    } catch {
      if (torchTrackRef.current !== track) return;
      torchFailsRef.current += 1;
      if (torchFailsRef.current === 5) setTorchLost(true);
      await new Promise((r) => setTimeout(r, 200));
    } finally {
      if (torchTrackRef.current === track) torchBusyRef.current = false;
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
    if (joiningRef.current) return;
    joiningRef.current = true;
    setJoining(true);
    setErr(null);
    try {
      const res = await fetch(stateUrl(), { cache: "no-store" }).catch(() => {
        throw new Error("Could not reach the show. Check your connection and try again.");
      });
      const data = (await res.json().catch(() => ({}))) as LightShowState & {
        error?: string;
      };
      if (!res.ok || !data.campaignId) throw new Error(data.error || "Could not join the show.");
      stateRef.current = data;
      hitQueueRef.current = [];
      lastHitSeqRef.current = 0;
      setTitle(data.title);
      offsetRef.current = await syncLightShowClockOffset();
      attachTorch(await openTorch());
      await keepAwake();
      setPhase("live");
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Could not join the show.");
    } finally {
      joiningRef.current = false;
      setJoining(false);
    }
  }, [attachTorch, keepAwake, stateUrl]);

  useEffect(() => {
    if (phase !== "live") return;
    const supabase = createClient();
    const campaignId = stateRef.current?.campaignId;
    if (!campaignId) return;
    const stateKey = importLightShowPublicKey(stateRef.current?.verifyKeys?.state);
    const hitKey = importLightShowPublicKey(stateRef.current?.verifyKeys?.hit);
    let closed = false;
    let connected = false;
    let lastBroadcastAt = 0;
    let poll: number | undefined;

    const accept = (next: LightShowState) => {
      const current = stateRef.current;
      if (closed || next.campaignId !== campaignId || !isNewerLightShowState(current, next)) return false;
      if (!current || next.epoch !== current.epoch || next.status !== "running") {
        hitQueueRef.current = [];
        lastHitSeqRef.current = 0;
      }
      stateRef.current = { ...next, verifyKeys: next.verifyKeys ?? current?.verifyKeys };
      return true;
    };

    const channel = supabase
      .channel(lightShowChannel(campaignId))
      .on("broadcast", { event: "state" }, async ({ payload }) => {
        const next = (await openLightShowMessage(await stateKey, "state", payload)) as LightShowState | null;
        if (next && accept(next)) lastBroadcastAt = Date.now();
      })
      .on("broadcast", { event: "hit" }, async ({ payload }) => {
        if (stateRef.current?.status !== "running") return;
        const hit = parseLightShowHit(await openLightShowMessage(await hitKey, "hit", payload));
        const state = stateRef.current;
        if (closed || !hit || !state) return;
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
      .subscribe((status) => {
        const was = connected;
        connected = status === "SUBSCRIBED";
        // Catch up on anything missed while disconnected.
        if (connected !== was && !closed) schedule(connected ? 500 + Math.random() * 1500 : 1000);
      });

    const refresh = async () => {
      try {
        const res = await fetch(stateUrl(), { cache: "no-store" });
        const data = (await res.json().catch(() => ({}))) as LightShowState & {
          error?: string;
          eventEnded?: boolean;
        };
        if (closed) return;
        if (res.status === 403 || res.status === 404) {
          if (data.error && (data.eventEnded || code.startsWith("pass-"))) {
            setErr(data.error || "This pass can no longer join the show.");
            setPhase("notice");
          }
          return;
        }
        if (!res.ok || !data.campaignId) return;
        const current = stateRef.current;
        if (current && Date.now() - lastBroadcastAt < 2500 && data.epoch === current.epoch) return;
        accept(data);
      } catch {
        /* keep the last state */
      }
    };
    const schedule = (delay = lightShowPollDelay(connected) * (0.85 + Math.random() * 0.3)) => {
      window.clearTimeout(poll);
      poll = window.setTimeout(() => {
        void refresh().finally(() => {
          if (!closed) schedule();
        });
      }, delay);
    };
    schedule();

    const resyncClock = () => {
      void syncLightShowClockOffset(3)
        .then((offset) => {
          offsetRef.current = offset;
        })
        .catch(() => undefined);
    };
    let wasHidden = false;
    const onVisible = () => {
      if (document.visibilityState !== "visible") {
        wasHidden = true;
        return;
      }
      resyncClock();
      void keepAwake();
      schedule(0);
      if (wasHidden || torchTrackRef.current?.readyState === "ended") void recoverTorch();
      wasHidden = false;
    };
    const clock = window.setInterval(resyncClock, 120000);
    document.addEventListener("visibilitychange", onVisible);
    rafRef.current = requestAnimationFrame(paint);

    const halt = () => {
      stopHardware();
      setPhase("stopped");
    };
    window.addEventListener("pagehide", halt);

    return () => {
      closed = true;
      window.clearTimeout(poll);
      window.clearInterval(clock);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pagehide", halt);
      void supabase.removeChannel(channel);
      stopHardware();
    };
  }, [code, keepAwake, paint, phase, recoverTorch, stateUrl, stopHardware]);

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
                className="w-full rounded-md bg-hh-primary px-4 py-3 text-sm font-semibold text-white disabled:opacity-60"
                disabled={joining}
                onClick={() => void join()}
              >
                {joining ? "Joining…" : "I Agree - Join Show"}
              </button>
              <button
                type="button"
                className="w-full text-center text-xs font-medium text-red-600 underline disabled:opacity-60"
                disabled={joining}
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
      {torchLost ? (
        <div className="mt-6 max-w-sm" role="alert">
          <p className="text-sm text-amber-200">Your phone paused the flashlight.</p>
          <button
            type="button"
            className="mt-3 rounded-full bg-amber-300 px-6 py-3 text-sm font-bold text-slate-900"
            onClick={() => void recoverTorch()}
          >
            Turn flashlight back on
          </button>
        </div>
      ) : null}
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

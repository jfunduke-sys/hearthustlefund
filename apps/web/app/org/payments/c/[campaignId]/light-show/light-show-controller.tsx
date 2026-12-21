"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import {
  LIGHT_SHOW_PRESETS,
  type BeatSensitivity,
  type LightShowPreset,
  type LightShowState,
} from "@/lib/light-show";
import { startOrganizerBeatListen } from "@/lib/light-show-beat";

async function readClockOffset(): Promise<number> {
  const t0 = Date.now();
  const res = await fetch("/api/time", { cache: "no-store" });
  const data = (await res.json()) as { serverMs?: number };
  const t1 = Date.now();
  if (typeof data.serverMs !== "number") return 0;
  return data.serverMs - (t0 + (t1 - t0) / 2);
}

function beatDeviceId(campaignId: string): string {
  const key = `hh-light-show-beat-device:${campaignId}`;
  const existing = window.localStorage.getItem(key);
  if (existing) return existing;
  const next =
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `dev-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  window.localStorage.setItem(key, next);
  return next;
}

const SENSITIVITY_OPTIONS: Array<{ id: BeatSensitivity; label: string }> = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
];

export default function LightShowController({
  campaignId,
  appBase,
  compact = false,
}: {
  campaignId: string;
  appBase: string;
  compact?: boolean;
}) {
  const [state, setState] = useState<LightShowState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preset, setPreset] = useState<LightShowPreset>("hold_on");
  const [copied, setCopied] = useState(false);
  const [listening, setListening] = useState(false);
  const [deviceId, setDeviceId] = useState("");
  const [sensitivity, setSensitivity] = useState<BeatSensitivity>("medium");
  const [meterLevel, setMeterLevel] = useState(0);
  const [meterHit, setMeterHit] = useState(false);
  const [hitsHeard, setHitsHeard] = useState(0);
  const [hitsSent, setHitsSent] = useState(0);
  const listenRef = useRef<{ stop: () => void } | null>(null);
  const listeningRef = useRef(false);
  const offsetRef = useRef(0);
  const deviceIdRef = useRef("");
  const startingListenRef = useRef(false);
  const micBlockedRef = useRef(false);
  const sensitivityRef = useRef<BeatSensitivity>("medium");
  const runningBeatRef = useRef(false);
  const hitInFlightRef = useRef(false);
  const pendingHitRef = useRef<{
    seq: number;
    playAtServerMs: number;
    pulseMs: number;
    strength: number;
  } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(
      `/api/org/light-show/control?campaignId=${encodeURIComponent(campaignId)}`,
      { cache: "no-store" }
    );
    const data = (await res.json().catch(() => ({}))) as LightShowState & {
      error?: string;
    };
    if (!res.ok) throw new Error(data.error || "Could not load the light show.");
    setState(data);
    setPreset((current) => (listeningRef.current ? current : data.presetType));
    runningBeatRef.current =
      data.status === "running" && data.presetType === "beat_flash";
    return data;
  }, [campaignId]);

  useEffect(() => {
    const id = beatDeviceId(campaignId);
    deviceIdRef.current = id;
    setDeviceId(id);
    void load().catch((e: unknown) =>
      setErr(e instanceof Error ? e.message : "Could not load the light show.")
    );
    const poll = window.setInterval(() => {
      void load().catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(poll);
  }, [campaignId, load]);

  const send = useCallback(
    async (body: Record<string, unknown>, quiet = false) => {
      if (!quiet) {
        setBusy(true);
        setErr(null);
      }
      try {
        const res = await fetch("/api/org/light-show/control", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            campaignId,
            deviceId: deviceIdRef.current,
            ...body,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as LightShowState & {
          error?: string;
        };
        if (!res.ok) {
          if (data.campaignId) {
            setState(data);
            setPreset(data.presetType);
            runningBeatRef.current =
              data.status === "running" && data.presetType === "beat_flash";
          }
          throw new Error(data.error || "Could not update the show.");
        }
        setState(data);
        if (!quiet) setPreset(data.presetType);
        runningBeatRef.current =
          data.status === "running" && data.presetType === "beat_flash";
        return data;
      } catch (e: unknown) {
        setErr(e instanceof Error ? e.message : "Could not update the show.");
        return null;
      } finally {
        if (!quiet) setBusy(false);
      }
    },
    [campaignId]
  );

  const sendHit = useCallback(
    async (hit: {
      seq: number;
      playAtServerMs: number;
      pulseMs: number;
      strength: number;
    }) => {
      if (!runningBeatRef.current) return;
      if (hitInFlightRef.current) {
        pendingHitRef.current = hit;
        return;
      }
      hitInFlightRef.current = true;
      try {
        const res = await fetch("/api/org/light-show/hit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            campaignId,
            deviceId: deviceIdRef.current,
            ...hit,
          }),
        });
        if (res.ok) {
          setHitsSent((count) => count + 1);
        } else {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          setErr(data.error || "Could not send the beat hit to guest phones.");
        }
      } catch {
        setErr("Could not send the beat hit to guest phones.");
      } finally {
        hitInFlightRef.current = false;
        const pending = pendingHitRef.current;
        pendingHitRef.current = null;
        if (pending) void sendHit(pending);
      }
    },
    [campaignId]
  );

  const stopListen = useCallback(() => {
    listenRef.current?.stop();
    listenRef.current = null;
    listeningRef.current = false;
    setListening(false);
    setMeterLevel(0);
    setMeterHit(false);
  }, []);

  const releaseBeat = useCallback(async () => {
    stopListen();
    await send({ action: "beat_release" });
  }, [send, stopListen]);

  useEffect(() => {
    const release = () => {
      if (!listenRef.current) return;
      stopListen();
      void fetch("/api/org/light-show/control", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          campaignId,
          action: "beat_release",
          deviceId: deviceIdRef.current,
        }),
        keepalive: true,
      }).catch(() => undefined);
    };
    window.addEventListener("pagehide", release);
    return () => {
      window.removeEventListener("pagehide", release);
      release();
    };
  }, [campaignId, stopListen]);

  const startListen = useCallback(async () => {
    if (startingListenRef.current || listenRef.current) return;
    startingListenRef.current = true;
    micBlockedRef.current = false;
    setErr(null);
    setHitsHeard(0);
    setHitsSent(0);
    try {
      const claimed = await send({ action: "beat_claim" });
      if (!claimed) return;
      offsetRef.current = await readClockOffset();
      stopListen();
      const listener = await startOrganizerBeatListen({
        clockOffsetMs: () => offsetRef.current,
        sensitivity: () => sensitivityRef.current,
        onError: (message) => setErr(message),
        onMeter: (meter) => {
          setMeterLevel(meter.level);
          if (meter.hit) {
            setMeterHit(true);
            window.setTimeout(() => setMeterHit(false), 120);
          }
        },
        onHit: (hit) => {
          setHitsHeard((count) => count + 1);
          void sendHit(hit);
        },
      });
      listenRef.current = listener;
      listeningRef.current = true;
      setListening(true);
    } catch (e: unknown) {
      micBlockedRef.current = true;
      await send({ action: "beat_release" });
      setErr(
        e instanceof Error
          ? e.message
          : "Microphone permission is needed so this device can follow the beat."
      );
    } finally {
      startingListenRef.current = false;
    }
  }, [send, sendHit, stopListen]);

  useEffect(() => {
    if (!listening) return;
    const id = window.setInterval(() => {
      void fetch("/api/org/light-show/control", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          campaignId,
          action: "beat_heartbeat",
          deviceId: deviceIdRef.current,
        }),
      })
        .then(async (res) => {
          if (res.ok) return;
          stopListen();
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          setErr(data.error || "This device no longer holds the beat microphone.");
        })
        .catch(() => undefined);
    }, 3000);
    return () => window.clearInterval(id);
  }, [campaignId, listening, stopListen]);

  const joinCode = state?.joinCode ?? "";
  const showUrl = useMemo(() => {
    if (!joinCode) return "";
    const origin =
      appBase || (typeof window !== "undefined" ? window.location.origin : "");
    return `${origin}/show/${encodeURIComponent(joinCode)}`;
  }, [appBase, joinCode]);
  const qrSrc = showUrl ? `/api/qr?url=${encodeURIComponent(showUrl)}` : "";
  const enabled = state?.enabled === true;
  const holderActive = state?.beatListenerActive === true;
  const thisDeviceHoldsBeat =
    holderActive &&
    Boolean(deviceId) &&
    state?.beatListenerDeviceId === deviceId;
  const otherDeviceHoldsBeat = holderActive && !thisDeviceHoldsBeat;
  const holderLabel = state?.beatListenerName
    ? `${state.beatListenerName} (${state.beatListenerRole || "co-organizer"})`
    : "another organizer";

  useEffect(() => {
    if (listening && !thisDeviceHoldsBeat && state) {
      stopListen();
    }
  }, [listening, state, stopListen, thisDeviceHoldsBeat]);

  useEffect(() => {
    if (
      enabled &&
      preset === "beat_flash" &&
      thisDeviceHoldsBeat &&
      !listening &&
      !busy &&
      !micBlockedRef.current
    ) {
      void startListen();
    }
  }, [
    busy,
    enabled,
    listening,
    preset,
    startListen,
    thisDeviceHoldsBeat,
  ]);

  useEffect(() => {
    if (preset !== "beat_flash" && (listening || thisDeviceHoldsBeat)) {
      void releaseBeat();
    }
  }, [listening, preset, releaseBeat, thisDeviceHoldsBeat]);

  return (
    <div className={compact ? "space-y-4" : "mx-auto max-w-4xl space-y-4 px-4 py-5"}>
      <section className="rounded-2xl bg-white p-4 text-slate-900">
        <ToggleSwitch
          id={`light-show-enabled-${campaignId}`}
          checked={enabled}
          onCheckedChange={(on) => {
            if (!on) void releaseBeat();
            void send({ action: on ? "enable" : "disable" });
          }}
          label="Flashlight show"
          description="Turn this on before the event. Guests join once from the ticket and keep that same link open for every sequence."
        />
        {enabled ? (
          <>
            <p className="mt-3 text-sm text-slate-600">
              Show code:{" "}
              <span className="font-mono text-base font-bold tracking-wider">
                {joinCode || "—"}
              </span>
            </p>
            {showUrl ? (
              <div className="mt-3 flex flex-wrap items-start gap-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrSrc}
                  alt="Flashlight show QR code"
                  className="h-40 w-40 rounded-xl border bg-white p-2"
                />
                <div className="space-y-2">
                  <p className="break-all font-mono text-xs text-slate-600">{showUrl}</p>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      void navigator.clipboard.writeText(showUrl).then(() => {
                        setCopied(true);
                        setTimeout(() => setCopied(false), 2000);
                      })
                    }
                  >
                    {copied ? "Copied" : "Copy show link"}
                  </Button>
                </div>
              </div>
            ) : null}
            <p className="mt-3 text-xs text-amber-800">
              Before a live gym show with more than 150 phones, upgrade Supabase to
              Pro. The free plan caps Realtime at 200 connections.
            </p>
          </>
        ) : null}
      </section>

      {enabled ? (
        <>
          <section className="rounded-2xl bg-white p-4 text-slate-900">
            <h2 className="font-semibold">Choose the next flashlight sequence</h2>
            <p className="mt-1 text-sm text-slate-600">
              Pick a sequence, wait until the announcer is ready, then tap Start.
              Guests stay on the same link between sequences.
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {LIGHT_SHOW_PRESETS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`rounded-xl border px-3 py-3 text-left ${
                    preset === item.id
                      ? "border-hh-primary bg-red-50"
                      : "border-slate-200"
                  }`}
                  onClick={() => {
                    setPreset(item.id);
                    void send({ action: "preset", presetType: item.id });
                  }}
                >
                  <p className="font-semibold">{item.label}</p>
                  <p className="text-xs text-slate-500">{item.hint}</p>
                </button>
              ))}
            </div>
          </section>

          {preset === "beat_flash" ? (
            <section className="rounded-2xl bg-white p-4 text-slate-900">
              <h2 className="font-semibold">Beat Flash</h2>
              <p className="mt-1 text-sm text-slate-600">
                Only one organizer device can use its microphone to catch the beat.
                Guest phones do not use a microphone. Hold the listening phone or
                laptop next to a speaker so it hears the kick drum more than the
                crowd.
              </p>
              <div className="mt-3">
                <ToggleSwitch
                  id={`beat-mic-${campaignId}`}
                  checked={thisDeviceHoldsBeat || listening}
                  disabled={otherDeviceHoldsBeat || busy}
                  onCheckedChange={(on) => {
                    if (on) void startListen();
                    else void releaseBeat();
                  }}
                  label="This device is the beat microphone"
                  description={
                    otherDeviceHoldsBeat
                      ? `${holderLabel} already has the beat microphone on.`
                      : thisDeviceHoldsBeat || listening
                        ? "Listening next to the speaker. Start when you are ready. Phones stay dark until the music hits."
                        : "Turn this on, then hold this device next to a speaker."
                  }
                />
              </div>
              {thisDeviceHoldsBeat || listening ? (
                <div className="mt-4 space-y-3">
                  <div>
                    <p className="text-sm font-medium">Sensitivity</p>
                    <div className="mt-2 grid grid-cols-3 gap-2">
                      {SENSITIVITY_OPTIONS.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          className={`rounded-xl border px-3 py-2 text-sm font-semibold ${
                            sensitivity === item.id
                              ? "border-hh-primary bg-red-50"
                              : "border-slate-200"
                          }`}
                          onClick={() => {
                            sensitivityRef.current = item.id;
                            setSensitivity(item.id);
                          }}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                    <p className="mt-2 text-xs text-slate-500">
                      Medium is the usual gym setting. Use Low if crowd noise is
                      flashing the lights. Use High if kicks are being missed.
                    </p>
                  </div>
                  <div>
                    <p className="text-sm font-medium">Kick meter</p>
                    <div className="mt-2 h-3 overflow-hidden rounded-full bg-slate-200">
                      <div
                        className={`h-full rounded-full transition-[width] duration-75 ${
                          meterHit ? "bg-emerald-500" : "bg-hh-primary"
                        }`}
                        style={{ width: `${Math.round(meterLevel * 100)}%` }}
                      />
                    </div>
                    <p className="mt-2 text-xs text-slate-500">
                      Hits heard: {hitsHeard}
                      {state?.status === "running" ? ` · hits sent: ${hitsSent}` : ""}
                    </p>
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}

          <section>
            {state?.status === "running" ? (
              <Button
                type="button"
                className="h-14 w-full bg-red-700 text-lg text-white"
                disabled={busy}
                onClick={() => {
                  void send({ action: "stop" });
                }}
              >
                Stop
              </Button>
            ) : (
              <Button
                type="button"
                className="h-14 w-full bg-emerald-600 text-lg text-white"
                disabled={busy || (preset === "beat_flash" && !holderActive)}
                onClick={() => {
                  if (preset === "beat_flash") runningBeatRef.current = true;
                  void send({
                    action: "start",
                    presetType: preset,
                  }).then((next) => {
                    if (!next) runningBeatRef.current = false;
                  });
                }}
              >
                Start
              </Button>
            )}
          </section>
          {state ? (
            <p className={`text-sm ${compact ? "text-slate-600" : "text-slate-300"}`}>
              Status: {state.status}
              {state.status === "running"
                ? " · phones start together in about 2 seconds"
                : " · guests can keep the same link open"}
            </p>
          ) : null}
        </>
      ) : null}
      {err ? (
        <p className={`text-sm ${compact ? "text-red-600" : "text-red-300"}`}>{err}</p>
      ) : null}
    </div>
  );
}

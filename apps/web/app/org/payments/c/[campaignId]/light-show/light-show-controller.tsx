"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import {
  LIGHT_SHOW_PRESETS,
  type LightShowPreset,
  type LightShowState,
} from "@/lib/light-show";
import { startOrganizerBeatListen } from "@/lib/light-show-beat";
import { analyzeIntroFile, startIntroSongListen } from "@/lib/light-show-intro";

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
  const [heardBpm, setHeardBpm] = useState<number | null>(null);
  const [introBusy, setIntroBusy] = useState(false);
  const [deviceId, setDeviceId] = useState("");
  const listenRef = useRef<{ stop: () => void } | null>(null);
  const listeningRef = useRef(false);
  const offsetRef = useRef(0);
  const lastBeatSendRef = useRef(0);
  const deviceIdRef = useRef("");
  const startingListenRef = useRef(false);
  const micBlockedRef = useRef(false);
  const stateRef = useRef<LightShowState | null>(null);
  const listenModeRef = useRef<"live" | "intro" | null>(null);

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
    stateRef.current = data;
    setPreset((current) => (listeningRef.current ? current : data.presetType));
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
            stateRef.current = data;
            setPreset(data.presetType);
          }
          throw new Error(data.error || "Could not update the show.");
        }
        setState(data);
        stateRef.current = data;
        if (!quiet) setPreset(data.presetType);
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

  const stopListen = useCallback(() => {
    listenRef.current?.stop();
    listenRef.current = null;
    listeningRef.current = false;
    listenModeRef.current = null;
    setListening(false);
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
    try {
      const claimed = await send({ action: "beat_claim" });
      if (!claimed) return;
      offsetRef.current = await readClockOffset();
      stopListen();
      const current = stateRef.current ?? claimed;
      const introArmedNow =
        current.status === "armed" &&
        current.introActive === true &&
        Array.isArray(current.introMatchEnvelope) &&
        current.introMatchEnvelope.length >= 40;
      if (current.introActive && current.status === "running") {
        listenRef.current = { stop: () => undefined };
        listenModeRef.current = "intro";
        listeningRef.current = true;
        setListening(true);
        return;
      }
      const listener = introArmedNow
        ? await startIntroSongListen({
            matchEnvelope: current.introMatchEnvelope ?? [],
            clockOffsetMs: () => offsetRef.current,
            onError: (message) => setErr(message),
            onLock: (songStartServerMs) => {
              void send({ action: "intro_lock", songStartServerMs }, true);
            },
          })
        : await startOrganizerBeatListen({
            clockOffsetMs: () => offsetRef.current,
            onError: (message) => setErr(message),
            onUpdate: (update) => {
              setHeardBpm(update.bpm);
              const now = Date.now();
              if (now - lastBeatSendRef.current < 80) return;
              lastBeatSendRef.current = now;
              void send(
                {
                  action: "beat",
                  bpm: update.bpm,
                  beatZeroServerMs: update.beatZeroServerMs,
                },
                true
              );
            },
          });
      listenRef.current = listener;
      listenModeRef.current = introArmedNow ? "intro" : "live";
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
  }, [send, stopListen]);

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
  const introReady = state?.introReady === true;
  const introArmed = state?.status === "armed" && state.introActive === true;
  const introEnvelopeKey = state?.introMatchEnvelope?.length ?? 0;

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
    if (!thisDeviceHoldsBeat || !listening) return;
    const wantMode = introArmed
      ? "intro"
      : state?.introActive && state.status === "running"
        ? "intro"
        : "live";
    if (listenModeRef.current && listenModeRef.current !== wantMode) {
      stopListen();
    }
  }, [
    introArmed,
    introEnvelopeKey,
    listening,
    state?.introActive,
    state?.status,
    stopListen,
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
                        ? introArmed
                          ? "Armed. Play the intro song on the gym system."
                          : heardBpm
                            ? "Beat locked. Flashlights will follow the song."
                            : "Listening next to the speaker. Wait until the song has a steady beat."
                        : "Turn this on, then hold this device next to a speaker."
                  }
                />
              </div>
              <div className="mt-4 rounded-xl border border-slate-200 p-3">
                <p className="font-semibold">Intro song</p>
                <p className="mt-1 text-sm text-slate-600">
                  Upload the song before the event. The app finds the beat from
                  that file. The gym can still play the song on its own sound
                  system.
                </p>
                <label className="mt-3 block text-sm font-medium text-slate-700">
                  Upload intro song
                  <input
                    type="file"
                    accept="audio/*,.mp3,.m4a,.wav,.aac"
                    className="mt-1 block w-full text-sm"
                    disabled={introBusy || busy || introArmed}
                    onChange={(event) => {
                      const file = event.target.files?.[0] ?? null;
                      event.target.value = "";
                      if (!file) return;
                      setIntroBusy(true);
                      setErr(null);
                      void analyzeIntroFile(file)
                        .then((analysis) =>
                          send({
                            action: "save_intro",
                            fileName: analysis.fileName,
                            durationMs: analysis.durationMs,
                            bpm: analysis.bpm,
                            beatTimesMs: analysis.beatTimesMs,
                            matchEnvelope: analysis.matchEnvelope,
                          })
                        )
                        .catch((e: unknown) => {
                          setErr(
                            e instanceof Error
                              ? e.message
                              : "Could not read that intro song."
                          );
                        })
                        .finally(() => setIntroBusy(false));
                    }}
                  />
                </label>
                {introBusy ? (
                  <p className="mt-2 text-sm text-slate-600">Finding the beat…</p>
                ) : introReady ? (
                  <p className="mt-2 text-sm text-slate-700">
                    Ready: {state?.introFileName || "Intro song"}
                    {state?.bpm ? ` · ${state.bpm} BPM` : ""}
                  </p>
                ) : (
                  <p className="mt-2 text-sm text-slate-500">
                    No intro song uploaded yet. Live Beat Flash still works
                    without a file.
                  </p>
                )}
                {introReady ? (
                  <Button
                    type="button"
                    variant="secondary"
                    className="mt-3"
                    disabled={busy || introBusy || introArmed}
                    onClick={() => void send({ action: "clear_intro" })}
                  >
                    Remove intro song
                  </Button>
                ) : null}
              </div>
            </section>
          ) : null}

          <section className="grid gap-2 sm:grid-cols-3">
            {preset === "beat_flash" && introReady ? (
              <Button
                type="button"
                className="h-14 bg-emerald-600 text-lg text-white"
                disabled={busy || !holderActive || introArmed}
                onClick={() => {
                  void send({ action: "arm_intro" });
                }}
              >
                {introArmed ? "Armed" : "Arm Intro"}
              </Button>
            ) : (
              <Button
                type="button"
                className="h-14 bg-emerald-600 text-lg text-white"
                disabled={
                  busy ||
                  (preset === "beat_flash" &&
                    (!holderActive || (!heardBpm && !state?.bpm)))
                }
                onClick={() => {
                  void send({
                    action: "start",
                    presetType: preset,
                    bpm: preset === "beat_flash" ? heardBpm ?? state?.bpm : null,
                    beatZeroServerMs:
                      preset === "beat_flash" ? state?.beatZeroServerMs : null,
                  });
                }}
              >
                Start
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              className="h-14 text-lg"
              disabled={busy}
              onClick={() => {
                void send({ action: "stop" });
              }}
            >
              Stop
            </Button>
            <Button
              type="button"
              className="h-14 bg-red-700 text-lg text-white"
              disabled={busy}
              onClick={() => {
                void send({ action: "blackout" });
              }}
            >
              Blackout
            </Button>
          </section>
          {introArmed ? (
            <Button
              type="button"
              variant="secondary"
              className="h-12"
              disabled={busy || !thisDeviceHoldsBeat}
              onClick={() => {
                void send({ action: "song_started" });
              }}
            >
              Song started
            </Button>
          ) : null}
          {state ? (
            <p className={`text-sm ${compact ? "text-slate-600" : "text-slate-300"}`}>
              Status: {state.status}
              {state.status === "armed"
                ? " · play the intro song on the gym system"
                : state.status === "running"
                  ? state.introActive
                    ? " · flashlights are following the intro song"
                    : " · phones start together in about 2 seconds"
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

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import {
  LIGHT_SHOW_PRESETS,
  type LightShowPreset,
  type LightShowState,
} from "@/lib/light-show";
import {
  canCaptureComputerAudio,
  captureOrganizerComputerAudioStream,
  captureOrganizerMicStream,
  startOrganizerBeatListen,
  type BeatAudioSource,
} from "@/lib/light-show-beat";

async function readClockOffset(): Promise<number> {
  const t0 = Date.now();
  const res = await fetch("/api/time", { cache: "no-store" });
  const data = (await res.json()) as { serverMs?: number };
  const t1 = Date.now();
  if (typeof data.serverMs !== "number") return 0;
  return data.serverMs - (t0 + (t1 - t0) / 2);
}

function beatAudioSourceKey(campaignId: string): string {
  return `hh-light-show-beat-source:${campaignId}`;
}

function readBeatAudioSource(campaignId: string): BeatAudioSource {
  if (!canCaptureComputerAudio()) return "microphone";
  const saved = window.localStorage.getItem(beatAudioSourceKey(campaignId));
  return saved === "microphone" ? "microphone" : "computer";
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
  const [deviceId, setDeviceId] = useState("");
  const [beatAudioSource, setBeatAudioSource] =
    useState<BeatAudioSource>("microphone");
  const [setupOpen, setSetupOpen] = useState(false);
  const [computerAudioAvailable, setComputerAudioAvailable] = useState(false);
  const listenRef = useRef<{ stop: () => void } | null>(null);
  const listeningRef = useRef(false);
  const offsetRef = useRef(0);
  const deviceIdRef = useRef("");
  const startingListenRef = useRef(false);
  const micBlockedRef = useRef(false);
  const beatAudioSourceRef = useRef<BeatAudioSource>("microphone");
  const runningBeatRef = useRef(false);
  const hitInFlightRef = useRef(false);
  const lastHeartbeatAtRef = useRef(0);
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
    const available = canCaptureComputerAudio();
    setComputerAudioAvailable(available);
    const source = readBeatAudioSource(campaignId);
    beatAudioSourceRef.current = source;
    setBeatAudioSource(source);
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
        if (!res.ok) {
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
    let stream: MediaStream | null = null;
    try {
      const source = beatAudioSourceRef.current;
      stream =
        source === "computer"
          ? await captureOrganizerComputerAudioStream()
          : await captureOrganizerMicStream();
      const claimed = await send({ action: "beat_claim" });
      if (!claimed) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      offsetRef.current = await readClockOffset();
      stopListen();
      const listener = await startOrganizerBeatListen({
        stream,
        source,
        clockOffsetMs: () => offsetRef.current,
        detectLatencyMs: source === "computer" ? 12 : 28,
        onError: (message) => setErr(message),
        onEnded: () => {
          void releaseBeat();
          setErr(
            source === "computer"
              ? "Computer audio sharing stopped. Turn the beat listener on again and share the music audio."
              : "The beat microphone stopped. Turn it on again."
          );
        },
        onTick: () => {
          const now = Date.now();
          if (now - lastHeartbeatAtRef.current < 3000) return;
          lastHeartbeatAtRef.current = now;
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
              setErr(data.error || "This device no longer holds the beat listener.");
            })
            .catch(() => undefined);
        },
        onHit: (hit) => {
          void sendHit(hit);
        },
      });
      listenRef.current = listener;
      listeningRef.current = true;
      setListening(true);
    } catch (e: unknown) {
      stream?.getTracks().forEach((track) => track.stop());
      micBlockedRef.current = true;
      await send({ action: "beat_release" });
      setErr(
        e instanceof Error
          ? e.message
          : beatAudioSourceRef.current === "computer"
            ? "Chrome needs permission to share the music audio from this computer."
            : "Microphone permission is needed so this device can follow the beat."
      );
    } finally {
      startingListenRef.current = false;
    }
  }, [campaignId, releaseBeat, send, sendHit, stopListen]);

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
          setErr(data.error || "This device no longer holds the beat listener.");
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
      beatAudioSource === "microphone" &&
      thisDeviceHoldsBeat &&
      !listening &&
      !busy &&
      !micBlockedRef.current
    ) {
      void startListen();
    }
  }, [
    beatAudioSource,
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
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h2 className="font-semibold">Beat Flash</h2>
                <button
                  type="button"
                  className="text-sm font-medium text-hh-primary underline"
                  onClick={() => setSetupOpen(true)}
                >
                  Setup instructions
                </button>
              </div>
              <p className="mt-1 text-sm text-slate-600">
                Best practice is to play the music and run Beat Flash on the same
                laptop or MacBook, in Safari or Chrome. Guest phones do not listen
                for the beat. After sharing computer audio, you can switch to the
                music tab. Leave this light show page open.
              </p>
              <p className="mt-2 text-sm text-slate-700">
                Tap Start, wait 3 seconds, then start the music.
              </p>
              {computerAudioAvailable ? (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    className={`rounded-xl border px-3 py-2 text-sm font-semibold ${
                      beatAudioSource === "computer"
                        ? "border-hh-primary bg-red-50"
                        : "border-slate-200"
                    }`}
                    onClick={() => {
                      beatAudioSourceRef.current = "computer";
                      setBeatAudioSource("computer");
                      window.localStorage.setItem(
                        beatAudioSourceKey(campaignId),
                        "computer"
                      );
                      if (listening || thisDeviceHoldsBeat) void releaseBeat();
                    }}
                  >
                    Computer audio
                  </button>
                  <button
                    type="button"
                    className={`rounded-xl border px-3 py-2 text-sm font-semibold ${
                      beatAudioSource === "microphone"
                        ? "border-hh-primary bg-red-50"
                        : "border-slate-200"
                    }`}
                    onClick={() => {
                      beatAudioSourceRef.current = "microphone";
                      setBeatAudioSource("microphone");
                      window.localStorage.setItem(
                        beatAudioSourceKey(campaignId),
                        "microphone"
                      );
                      if (listening || thisDeviceHoldsBeat) void releaseBeat();
                    }}
                  >
                    Microphone
                  </button>
                </div>
              ) : null}
              <div className="mt-3">
                <ToggleSwitch
                  id={`beat-mic-${campaignId}`}
                  checked={thisDeviceHoldsBeat || listening}
                  disabled={otherDeviceHoldsBeat || busy}
                  onCheckedChange={(on) => {
                    if (on) void startListen();
                    else void releaseBeat();
                  }}
                  label={
                    beatAudioSource === "computer"
                      ? "This computer is listening to the music"
                      : "This device is the beat microphone"
                  }
                  description={
                    otherDeviceHoldsBeat
                      ? `${holderLabel} already has the beat listener on.`
                      : thisDeviceHoldsBeat && !listening
                        ? "Turn this on again so this device can hear the music."
                        : thisDeviceHoldsBeat || listening
                          ? beatAudioSource === "computer"
                            ? "Listening to this computer's music. You can switch to the music tab. Tap Start, wait 3 seconds, then start the music."
                            : "Listening with the microphone. Tap Start, wait 3 seconds, then start the music."
                          : beatAudioSource === "computer"
                            ? "Turn this on, then share the music tab or this computer's audio in Chrome."
                            : "Turn this on. On a laptop or MacBook, play the music on this same computer. On a phone, hold it next to a speaker."
                  }
                />
              </div>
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
      <Dialog open={setupOpen} onOpenChange={setSetupOpen}>
        <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto text-slate-900">
          <DialogHeader>
            <DialogTitle>Beat Flash setup</DialogTitle>
            <DialogDescription>
              Best practice is to play the music and run the light show on the
              same laptop or MacBook, in Safari or Chrome.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 text-sm text-slate-700">
            <section>
              <h3 className="font-semibold text-slate-900">
                Same laptop or MacBook
              </h3>
              <ol className="mt-2 list-decimal space-y-1 pl-5">
                <li>Open the light show controls on that computer.</li>
                <li>Play the music on the same computer.</li>
                <li>
                  In Chrome, choose Computer audio, turn the listener on, then
                  share the music tab with Share tab audio, or share the entire
                  screen with Share system audio.
                </li>
                <li>
                  After sharing, you can switch to the music tab to start or
                  control the song. Leave the light show page open in the other
                  tab so Beat Flash can keep following the music.
                </li>
                <li>
                  In Safari, choose Microphone. Safari cannot share computer
                  audio, so the MacBook microphone listens while the music plays
                  on that same MacBook.
                </li>
                <li>Tap Start, wait 3 seconds, then start the music.</li>
              </ol>
            </section>
            <section>
              <h3 className="font-semibold text-slate-900">
                Microphone setup
              </h3>
              <ol className="mt-2 list-decimal space-y-1 pl-5">
                <li>
                  Use this if you are on Safari, an iPad, a phone, or Chrome
                  cannot share computer audio.
                </li>
                <li>
                  Turn on the beat microphone on one organizer device only.
                </li>
                <li>
                  If the music is playing on that same laptop or MacBook, leave
                  the computer where it is and keep the volume up.
                </li>
                <li>
                  If the music is playing from another device or the gym
                  speakers, hold the listening phone or laptop next to a speaker
                  and away from the crowd.
                </li>
                <li>Tap Start, wait 3 seconds, then start the music.</li>
              </ol>
            </section>
            <p>
              Mute notification sounds if Chrome is sharing the whole
              computer&apos;s audio. Guest phones never use a microphone.
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

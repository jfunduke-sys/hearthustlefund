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
import { InfoTip } from "@/components/ui/info-tip";
import { CopyQrButton } from "@/components/copy-qr-button";
import { createClient } from "@/lib/supabase/client";
import { importLightShowSigningKey, signLightShowMessage } from "@/lib/light-show-signing";
import {
  LIGHT_SHOW_ENDED_MESSAGE,
  LIGHT_SHOW_PRESETS,
  lightShowChannel,
  parseLightShowHit,
  syncLightShowClockOffset,
  type LightShowPreset,
  type LightShowState,
} from "@/lib/light-show";
import {
  beatCaptureErrorMessage,
  canCaptureComputerAudio,
  captureOrganizerComputerAudioStream,
  captureOrganizerMicStream,
  startOrganizerBeatListen,
  type BeatAudioSource,
} from "@/lib/light-show-beat";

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
  panel,
}: {
  campaignId: string;
  appBase: string;
  /** On the event page: a one-row summary that opens the full controls. */
  panel?: { open: boolean; initialEnabled: boolean; initialEnded: boolean; onOpen: () => void };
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
  const lastHeartbeatAtRef = useRef(0);
  const stateRef = useRef<LightShowState | null>(null);
  const hitChannelRef = useRef<ReturnType<ReturnType<typeof createClient>["channel"]> | null>(
    null
  );
  const hitChannelReadyRef = useRef(false);
  const hitKeyRef = useRef<{ d: string; key: Promise<CryptoKey> } | null>(null);
  const lastHeartbeatOkRef = useRef(0);

  const rememberHitKey = useCallback((data: LightShowState) => {
    const k = data.hitSigningKey;
    if (!k || hitKeyRef.current?.d === k.d) return;
    const key = importLightShowSigningKey(k);
    key.catch(() => {
      hitKeyRef.current = null;
      setErr("This browser cannot send beats. Open the show controls in Chrome or Safari.");
    });
    hitKeyRef.current = { d: k.d, key };
  }, []);

  const load = useCallback(async () => {
    const res = await fetch(
      `/api/org/light-show/control?campaignId=${encodeURIComponent(campaignId)}&deviceId=${encodeURIComponent(deviceIdRef.current)}`,
      { cache: "no-store" }
    );
    const data = (await res.json().catch(() => ({}))) as LightShowState & {
      error?: string;
    };
    if (!res.ok) throw new Error(data.error || "Could not load the light show.");
    rememberHitKey(data);
    stateRef.current = data;
    setState(data);
    setPreset((current) => (listeningRef.current ? current : data.presetType));
    runningBeatRef.current =
      data.status === "running" && data.presetType === "beat_flash";
    return data;
  }, [campaignId, rememberHitKey]);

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
    const supabase = createClient();
    const channel = supabase.channel(lightShowChannel(campaignId));
    hitChannelRef.current = channel;
    channel.subscribe((status) => {
      hitChannelReadyRef.current = status === "SUBSCRIBED";
    });
    return () => {
      window.clearInterval(poll);
      hitChannelReadyRef.current = false;
      hitChannelRef.current = null;
      void supabase.removeChannel(channel);
    };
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
            stateRef.current = data;
            setState(data);
            setPreset(data.presetType);
            runningBeatRef.current =
              data.status === "running" && data.presetType === "beat_flash";
          }
          throw new Error(data.error || "Could not update the show.");
        }
        rememberHitKey(data);
        stateRef.current = data;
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
    [campaignId, rememberHitKey]
  );

  const sendHit = useCallback(
    (hit: {
      seq: number;
      playAtServerMs: number;
      pulseMs: number;
      strength: number;
    }) => {
      const current = stateRef.current;
      const ownsBeat =
        listeningRef.current &&
        runningBeatRef.current &&
        current != null &&
        current.beatListenerDeviceId === deviceIdRef.current;
      const channel = hitChannelRef.current;
      if (!ownsBeat || !channel || !hitChannelReadyRef.current) return;
      const payload = parseLightShowHit({
        campaignId,
        epoch: current.epoch,
        // Time-based, so a restarted listener never repeats an old number.
        seq: Math.max(Date.now(), hit.seq),
        playAtServerMs: hit.playAtServerMs,
        pulseMs: hit.pulseMs,
        strength: hit.strength,
      });
      const signing = hitKeyRef.current;
      if (!payload || !signing) return;
      void signing.key
        .then((key) => signLightShowMessage(key, "hit", payload))
        .then((signed) =>
          channel.send({
            type: "broadcast",
            event: "hit",
            payload: signed,
          })
        )
        .catch(() => {
          setErr("Could not send the beat hit to guest phones.");
        });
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

  const heartbeat = useCallback(() => {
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
        const data = (await res.json().catch(() => ({}))) as Partial<LightShowState> & { error?: string };
        if (res.ok) {
          lastHeartbeatOkRef.current = Date.now();
          rememberHitKey(data as LightShowState);
          return;
        }
        // Only a definite hand-off stops the listener. Brief errors are retried.
        if (res.status !== 409 || !data.campaignId) return;
        stopListen();
        setErr(data.error || "This device no longer holds the beat listener.");
      })
      .catch(() => undefined);
  }, [campaignId, rememberHitKey, stopListen]);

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
      offsetRef.current = await syncLightShowClockOffset();
      stopListen();
      listeningRef.current = true;
      lastHeartbeatOkRef.current = Date.now();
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
        onTick: heartbeat,
        onHit: (hit) => {
          sendHit(hit);
        },
      });
      listenRef.current = listener;
      setListening(true);
    } catch (e: unknown) {
      listeningRef.current = false;
      stream?.getTracks().forEach((track) => track.stop());
      micBlockedRef.current = true;
      await send({ action: "beat_release" });
      setErr(beatCaptureErrorMessage(e, beatAudioSourceRef.current));
    } finally {
      startingListenRef.current = false;
    }
  }, [heartbeat, releaseBeat, send, sendHit, stopListen]);

  useEffect(() => {
    if (!listening) return;
    const id = window.setInterval(heartbeat, 3500);
    return () => window.clearInterval(id);
  }, [heartbeat, listening]);

  const keepAwake = listening || state?.status === "running";
  useEffect(() => {
    if (!keepAwake || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | null = null;
    let done = false;
    const request = () => {
      if (document.visibilityState !== "visible" || (lock && !lock.released)) return;
      navigator.wakeLock
        .request("screen")
        .then((next) => {
          if (done) void next.release().catch(() => undefined);
          else lock = next;
        })
        .catch(() => undefined);
    };
    request();
    document.addEventListener("visibilitychange", request);
    return () => {
      done = true;
      document.removeEventListener("visibilitychange", request);
      void lock?.release().catch(() => undefined);
    };
  }, [keepAwake]);

  useEffect(() => {
    if (!listening) return;
    const id = window.setInterval(() => {
      void syncLightShowClockOffset()
        .then((offset) => {
          offsetRef.current = offset;
        })
        .catch(() => undefined);
    }, 60000);
    return () => window.clearInterval(id);
  }, [listening]);

  const joinCode = state?.joinCode ?? "";
  const showUrl = useMemo(() => {
    if (!joinCode) return "";
    const origin =
      appBase || (typeof window !== "undefined" ? window.location.origin : "");
    return `${origin}/show/${encodeURIComponent(joinCode)}`;
  }, [appBase, joinCode]);
  const qrSrc = showUrl ? `/api/qr?url=${encodeURIComponent(showUrl)}` : "";
  const eventEnded = state ? state.eventEnded === true : panel?.initialEnded === true;
  const enabled = state?.enabled === true && !eventEnded;
  useEffect(() => {
    if (!eventEnded) return;
    stopListen();
    setErr(null);
  }, [eventEnded, stopListen]);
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
    if (!listening || thisDeviceHoldsBeat || !state) return;
    // Keep listening through a short connection drop on this device.
    const stillMine = state.beatListenerDeviceId === deviceId;
    if (stillMine && Date.now() - lastHeartbeatOkRef.current < 60000) return;
    stopListen();
    setErr("The beat listener lost its connection. Turn it on again.");
  }, [deviceId, listening, state, stopListen, thisDeviceHoldsBeat]);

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

  if (panel && !panel.open) {
    const on = state ? enabled : panel.initialEnabled && !eventEnded;
    const status = eventEnded
      ? LIGHT_SHOW_ENDED_MESSAGE
      : !on
      ? "Off. Turn it on to add the show link to tickets."
      : [
          state?.status === "running" ? "Running now" : "On. Tickets include the show link",
          listening ? "this device is listening for the beat" : null,
        ]
          .filter(Boolean)
          .join(" · ");
    return (
      <section className="rounded-xl border bg-white px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <ToggleSwitch
            id={`light-show-enabled-${campaignId}`}
            className="min-w-[14rem] flex-1 [&_label]:text-base [&_label]:font-semibold"
            checked={on}
            disabled={!state || busy || eventEnded}
            onCheckedChange={(next) => {
              if (!next) void releaseBeat();
              void send({ action: next ? "enable" : "disable" });
            }}
            label="Flashlight Show"
            info="On adds a Join the flashlight show link to tickets. You run the show from Open Show Controls."
            description={status}
          />
          {on ? (
            <Button type="button" variant="secondary" onClick={panel.onOpen}>
              Open Show Controls
            </Button>
          ) : null}
        </div>
        {err && !eventEnded ? (
          <p className="mt-2 text-sm text-red-600" role="alert">
            {err}
          </p>
        ) : null}
      </section>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-4 px-4 py-5">
      {eventEnded ? null : (
      <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-slate-900">
        <h2 className="font-semibold">Read this to the crowd</h2>
        <p className="mt-1 text-sm text-slate-700">
          Before the first flashlight sequence, read this aloud:
        </p>
        <div className="mt-2 space-y-2 rounded-xl bg-white px-3 py-3 text-sm font-medium text-slate-900">
          <p>
            Before we get started, a quick safety announcement: This light show
            features flashing lights and rapid changes in lighting. Anyone with
            photosensitive epilepsy or sensitivity to flashing lights should
            avoid viewing this portion of the show. Please move to a safe
            viewing area before we begin.
          </p>
          <p>Thank you, and enjoy the show!</p>
        </div>
      </section>
      )}

      <section className="rounded-2xl bg-white p-4 text-slate-900">
        <ToggleSwitch
          id={`light-show-enabled-${campaignId}`}
          checked={enabled}
          disabled={eventEnded}
          onCheckedChange={(on) => {
            if (!on) void releaseBeat();
            void send({ action: on ? "enable" : "disable" });
          }}
          label="Flashlight show"
          info="On adds a Join the flashlight show link to tickets. Guests keep that same link open for every sequence."
          description={
            eventEnded
              ? LIGHT_SHOW_ENDED_MESSAGE
              : "Turn this on before the event. Guests join once from the ticket and keep that same link open for every sequence."
          }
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
                  <div className="flex flex-wrap gap-2">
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
                    <CopyQrButton qrSrc={qrSrc} />
                  </div>
                </div>
              </div>
            ) : null}
            <p className="mt-3 text-sm font-semibold text-slate-800">
              {state?.guestCount ?? 0} {state?.guestCount === 1 ? "phone" : "phones"} in the show
            </p>
            <p className="mt-1 text-xs text-slate-500">
              The show stops for everyone at the event&apos;s finish time. If the
              night may run late, move the finish time later in Edit Event.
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
                <h2 className="inline-flex items-center gap-1.5 font-semibold">
                  Beat Flash
                  <InfoTip text="Computer audio listens to this laptop. Microphone listens through the device mic. Guest phones do not listen." />
                </h2>
                <button
                  type="button"
                  className="text-sm font-medium text-hh-primary underline"
                  onClick={() => setSetupOpen(true)}
                >
                  Setup instructions
                </button>
              </div>
              <p className="mt-1 text-sm text-slate-600">
                Play the music and run Beat Flash on the same laptop or MacBook.
                Open Setup instructions before the first song. Guest phones do
                not listen for the beat.
              </p>
              <p className="mt-2 text-sm text-slate-700">
                Tap Start, wait 3 seconds, then start the music. Beat Flash
                usually finds the song within a couple of seconds.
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
            <p className="text-sm text-slate-300">
              Status: {state.status}
              {state.status === "running"
                ? " · phones start together in about 2 seconds"
                : " · guests can keep the same link open"}
            </p>
          ) : null}
        </>
      ) : null}
      {err && !eventEnded ? (
        <p className="text-sm text-red-300">{err}</p>
      ) : null}
      <Dialog open={setupOpen} onOpenChange={setSetupOpen}>
        <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto text-slate-900">
          <DialogHeader>
            <DialogTitle>Beat Flash setup</DialogTitle>
            <DialogDescription>
              Best practice is to play the music and run Beat Flash on the same
              laptop or MacBook. Chrome can hear the computer audio directly.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 text-sm text-slate-700">
            <section>
              <h3 className="font-semibold text-slate-900">Chrome on a laptop or MacBook</h3>
              <ol className="mt-2 list-decimal space-y-1 pl-5">
                <li>Open the light show controls and the music on that same computer.</li>
                <li>Choose Computer audio and turn the listener on.</li>
                <li>
                  Share the music tab and turn on Share tab audio, or share the
                  entire screen and turn on Share system audio.
                </li>
                <li>
                  You can switch to the music tab. Leave the light show page
                  open, and do not stop sharing.
                </li>
                <li>Tap Start, wait 3 seconds, then start the music.</li>
                <li>
                  Beat Flash usually finds the song within a couple of seconds.
                  After that it should match.
                </li>
              </ol>
            </section>
            <section>
              <h3 className="font-semibold text-slate-900">Safari, iPad, phone, or microphone</h3>
              <ol className="mt-2 list-decimal space-y-1 pl-5">
                <li>
                  Use Microphone if you are on Safari, an iPad, a phone, or
                  Chrome cannot share computer audio. Safari cannot share
                  computer audio.
                </li>
                <li>Turn on the beat microphone on one organizer device only.</li>
                <li>
                  If the music is playing on that same laptop or MacBook, leave
                  the computer where it is and keep the volume up.
                </li>
                <li>
                  If the music is playing from another device or the gym
                  speakers, hold the listening device next to a speaker and away
                  from the crowd.
                </li>
                <li>Tap Start, wait 3 seconds, then start the music.</li>
              </ol>
            </section>
            <p>
              Only one organizer device can listen. Mute notification sounds if
              Chrome is sharing the whole computer&apos;s audio. Guest phones
              never use a microphone. If flashing stops, check that the light
              show page is still open and Chrome is still sharing the music.
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

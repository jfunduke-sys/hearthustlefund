"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  EVENT_CHECK_IN_RESULT_LABEL,
  eventCheckInSucceeded,
  formatAdmitCodeDisplay,
  parseAdmitScanPayload,
  type EventCheckInResult,
  CHECK_STUDENT_ID_PROMPT,
  FREE_STUDENT_PASS_LABEL,
  GUEST_APPROVAL_LABEL,
  isPassLocked,
  linkedPersonLabel,
  type EventPassDetails,
} from "@heart-and-hustle/shared";
import { OutsideGuestBadges } from "@/components/event-pass-cards";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type RecentScan = {
  id: string;
  result: string;
  holder_name: string | null;
  scanned_code: string;
  station_label: string | null;
  created_at: string;
};

type ScanOutcome = {
  result: EventCheckInResult;
  holderName: string | null;
  admitCode: string | null;
  checkedInAt: string | null;
  stationLabel: string | null;
  remaining: number;
  admittedCount: number;
  pass?: EventPassDetails & { ticketId: string };
};

function PassCheckInInfo({ pass }: { pass: EventPassDetails }) {
  if (pass.kind === "student") {
    return (
      <span className="mt-1 inline-block rounded bg-violet-700 px-2 py-0.5 text-xs font-black tracking-wider text-white">
        {FREE_STUDENT_PASS_LABEL}
      </span>
    );
  }
  return (
    <span className="mt-1 block space-y-1 text-sm">
      <span className="block font-semibold">{linkedPersonLabel(pass.kind, pass.linkedName)}</span>
      {pass.outsideGuest ? (
        <>
          <OutsideGuestBadges pass={pass} />
          <span className="block">
            School: {pass.school}
            {pass.approvalStatus ? ` · ${GUEST_APPROVAL_LABEL[pass.approvalStatus]}` : ""}
          </span>
        </>
      ) : null}
    </span>
  );
}

const STATION_KEY = "hh-event-checkin-station";
const RETRY_KEY = "hh-event-checkin-retry";
const CAMERA_COOLDOWN_MS = 4000;
const SAME_CODE_CLEAR_MS = 1200;
const JSQR_INTERVAL_MS = 120;
const JSQR_MAX_WIDTH = 640;

type LookupMatch = {
  id: string;
  holderName: string;
  admitCode: string;
  status: string;
  email: string | null;
  pass?: EventPassDetails;
};

function beep(ok: boolean) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = ok ? 880 : 220;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.12 : 0.28));
    osc.onended = () => void ctx.close();
  } catch {
    /* sound is optional */
  }
}

export default function EventCheckInClient({
  campaignId,
  initialRemaining,
  initialAdmitted,
  initialRecent,
  earlyMessage,
}: {
  campaignId: string;
  brand?: string;
  initialRemaining: number;
  initialAdmitted: number;
  initialRecent: RecentScan[];
  earlyMessage?: string | null;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const queueRef = useRef<string[]>([]);
  const busyRef = useRef(false);
  const cameraLockUntilRef = useRef(0);
  const visibleCameraCodeRef = useRef<{ code: string; lastSeen: number } | null>(
    null
  );
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const cameraOnRef = useRef(false);
  const jsQRRef = useRef<typeof import("jsqr").default | null>(null);
  const lastJsQrAtRef = useRef(0);

  const [station, setStation] = useState("");
  const [typed, setTyped] = useState("");
  const [lookup, setLookup] = useState("");
  const [matches, setMatches] = useState<LookupMatch[]>([]);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraErr, setCameraErr] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  const [scanErr, setScanErr] = useState<string | null>(null);
  const [remaining, setRemaining] = useState(initialRemaining);
  const [admitted, setAdmitted] = useState(initialAdmitted);
  const [recent, setRecent] = useState<RecentScan[]>(initialRecent);
  const [busy, setBusy] = useState(false);
  /** Holds further scans while staff check a student ID. */
  const awaitingIdRef = useRef(false);

  const canAutoFocusScanner = useCallback(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia("(pointer: fine)").matches;
  }, []);

  const focusScanner = useCallback(() => {
    if (cameraOnRef.current) return;
    if (!canAutoFocusScanner()) return;
    const el = inputRef.current;
    if (!el) return;
    const activeId = document.activeElement?.id;
    if (activeId === "station-label" || activeId === "guest-lookup") return;
    el.focus();
  }, [canAutoFocusScanner]);

  useEffect(() => {
    cameraOnRef.current = cameraOn;
  }, [cameraOn]);

  useEffect(() => {
    const saved = window.localStorage.getItem(`${STATION_KEY}:${campaignId}`);
    if (saved) setStation(saved);
    try {
      const queued = JSON.parse(
        window.localStorage.getItem(`${RETRY_KEY}:${campaignId}`) || "[]"
      ) as string[];
      if (Array.isArray(queued) && queued.length) {
        queueRef.current.push(...queued.filter((item) => typeof item === "string"));
      }
    } catch {
      /* ignore bad retry cache */
    }
    focusScanner();
  }, [campaignId, focusScanner]);

  useEffect(() => {
    const onVis = () => focusScanner();
    window.addEventListener("focus", onVis);
    document.addEventListener("visibilitychange", onVis);
    const id = window.setInterval(focusScanner, 1500);
    return () => {
      window.removeEventListener("focus", onVis);
      document.removeEventListener("visibilitychange", onVis);
      window.clearInterval(id);
    };
  }, [focusScanner]);

  const persistRetryQueue = useCallback(() => {
    window.localStorage.setItem(
      `${RETRY_KEY}:${campaignId}`,
      JSON.stringify(queueRef.current)
    );
  }, [campaignId]);

  const processQueue = useCallback(async () => {
    if (busyRef.current || awaitingIdRef.current) return;
    busyRef.current = true;
    setBusy(true);
    while (queueRef.current.length > 0 && !awaitingIdRef.current) {
      const raw = queueRef.current[0]!;
      try {
        const res = await fetch("/api/org/event-check-in", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            campaignId,
            code: raw,
            stationLabel: station.trim() || null,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as ScanOutcome & {
          error?: string;
        };
        queueRef.current.shift();
        persistRetryQueue();
        if (!res.ok) {
          setScanErr(data.error || "Could not check in this ticket.");
          beep(false);
          continue;
        }
        setScanErr(null);
        setOutcome(data);
        setRemaining(data.remaining);
        setAdmitted(data.admittedCount);
        if (data.result === "confirm_required") {
          awaitingIdRef.current = true;
          beep(true);
          break;
        }
        beep(eventCheckInSucceeded(data.result));
        setRecent((prev) =>
          [
            {
              id: `${Date.now()}-${data.admitCode ?? raw}`,
              result: data.result,
              holder_name: data.holderName,
              scanned_code: data.admitCode ?? raw,
              station_label: data.stationLabel,
              created_at: new Date().toISOString(),
            },
            ...prev,
          ].slice(0, 12)
        );
      } catch {
        persistRetryQueue();
        setScanErr("Network problem. The scan is saved and will retry.");
        beep(false);
        break;
      }
    }
    busyRef.current = false;
    setBusy(false);
    setTyped("");
    focusScanner();
  }, [campaignId, focusScanner, persistRetryQueue, station]);

  useEffect(() => {
    if (queueRef.current.length) void processQueue();
    const onOnline = () => {
      if (queueRef.current.length) void processQueue();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [processQueue]);

  const enqueueScan = useCallback(
    (raw: string) => {
      const text = raw.trim();
      if (!text) return;
      queueRef.current.push(text);
      void processQueue();
    },
    [processQueue]
  );

  const stopCamera = useCallback(() => {
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraOn(false);
  }, []);

  const startCamera = useCallback(async () => {
    setCameraErr(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      video.setAttribute("playsinline", "true");
      video.setAttribute("webkit-playsinline", "true");
      await video.play();
      inputRef.current?.blur();
      setCameraOn(true);

      const canvas = canvasRef.current;
      const detector =
        "BarcodeDetector" in window
          ? new (window as unknown as {
              BarcodeDetector: new (opts: { formats: string[] }) => {
                detect: (source: CanvasImageSource) => Promise<Array<{ rawValue: string }>>;
              };
            }).BarcodeDetector({ formats: ["qr_code"] })
          : null;

      if (!detector && !jsQRRef.current) {
        jsQRRef.current = (await import("jsqr")).default;
      }

      const tick = async () => {
        if (!videoRef.current || videoRef.current.readyState < 2) {
          rafRef.current = requestAnimationFrame(() => void tick());
          return;
        }
        try {
          let raw: string | null = null;
          if (detector) {
            const found = await detector.detect(videoRef.current);
            raw = found[0]?.rawValue ?? null;
          } else if (canvas && jsQRRef.current) {
            const nowMs = Date.now();
            if (nowMs - lastJsQrAtRef.current >= JSQR_INTERVAL_MS) {
              lastJsQrAtRef.current = nowMs;
              const ctx = canvas.getContext("2d");
              if (ctx) {
                const srcW = videoRef.current.videoWidth || JSQR_MAX_WIDTH;
                const srcH = videoRef.current.videoHeight || JSQR_MAX_WIDTH;
                const scale = Math.min(1, JSQR_MAX_WIDTH / srcW);
                canvas.width = Math.max(1, Math.round(srcW * scale));
                canvas.height = Math.max(1, Math.round(srcH * scale));
                ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
                const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const decoded = jsQRRef.current(image.data, image.width, image.height);
                raw = decoded?.data ?? null;
              }
            }
          }
          const now = Date.now();
          if (raw) {
            const parsed = parseAdmitScanPayload(raw) ?? raw;
            const visible = visibleCameraCodeRef.current;
            const sameCodeStillInView =
              visible?.code === parsed &&
              now - visible.lastSeen < SAME_CODE_CLEAR_MS;
            visibleCameraCodeRef.current = { code: parsed, lastSeen: now };
            if (!sameCodeStillInView && !awaitingIdRef.current && now >= cameraLockUntilRef.current) {
              cameraLockUntilRef.current = now + CAMERA_COOLDOWN_MS;
              enqueueScan(raw);
            }
          } else if (
            visibleCameraCodeRef.current &&
            now - visibleCameraCodeRef.current.lastSeen >= SAME_CODE_CLEAR_MS
          ) {
            visibleCameraCodeRef.current = null;
          }
        } catch {
          /* keep scanning */
        }
        rafRef.current = requestAnimationFrame(() => void tick());
      };
      rafRef.current = requestAnimationFrame(() => void tick());
    } catch {
      setCameraErr(
        "Camera permission is needed to scan with this device. You can still use a plug-in barcode scanner or type the code."
      );
    }
  }, [enqueueScan]);

  useEffect(() => () => stopCamera(), [stopCamera]);

  function releaseIdCheck(next: ScanOutcome | null) {
    awaitingIdRef.current = false;
    cameraLockUntilRef.current = Date.now() + CAMERA_COOLDOWN_MS;
    setOutcome(next);
    if (next) {
      setRemaining(next.remaining);
      setAdmitted(next.admittedCount);
      setMatches((prev) =>
        prev.map((m) =>
          m.admitCode !== next.admitCode
            ? m
            : { ...m, status: next.result === "void" ? "void" : "checked_in" }
        )
      );
    }
    if (queueRef.current.length) void processQueue();
    focusScanner();
  }

  async function resolveIdCheck(choice: "confirm" | "cancel" | "revoke") {
    if (!outcome?.pass || busyRef.current) return;
    setScanErr(null);
    if (choice === "cancel") {
      releaseIdCheck(null);
      return;
    }
    if (choice === "revoke" && !window.confirm(`Revoke the Free Student Pass for ${outcome.holderName}? This cannot be undone.`)) {
      return;
    }
    busyRef.current = true;
    setBusy(true);
    let next: ScanOutcome | null = null;
    try {
      const res = await fetch(choice === "confirm" ? "/api/org/event-check-in" : "/api/org/event-passes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          choice === "confirm"
            ? { campaignId, code: outcome.admitCode, stationLabel: station.trim() || null, confirmStudentId: true }
            : { campaignId, action: "revoke", ticketId: outcome.pass.ticketId }
        ),
      });
      const data = (await res.json().catch(() => ({}))) as ScanOutcome & { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not update this pass.");
      if (choice === "confirm") {
        next = data;
        const done = data;
        setRecent((prev) =>
          [
            {
              id: `${Date.now()}-${done.admitCode}`,
              result: done.result,
              holder_name: done.holderName,
              scanned_code: done.admitCode ?? "",
              station_label: done.stationLabel,
              created_at: new Date().toISOString(),
            },
            ...prev,
          ].slice(0, 12)
        );
      } else {
        next = { ...outcome, result: "void", remaining: Math.max(0, remaining - 1), admittedCount: admitted };
      }
      beep(eventCheckInSucceeded(next.result));
    } catch (e) {
      setScanErr(e instanceof Error ? e.message : "Network problem. Try again.");
      beep(false);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
    if (next) releaseIdCheck(next);
  }

  const awaitingId = outcome?.result === "confirm_required";
  const success = outcome ? eventCheckInSucceeded(outcome.result) : null;
  const bannerClass = awaitingId
    ? "border-4 border-dashed border-violet-300 bg-violet-700"
    : success == null
      ? "bg-slate-900"
      : success
        ? "bg-emerald-600"
        : "bg-red-600";

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-3 px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      {earlyMessage ? (
        <p className="rounded-xl border border-amber-400/70 bg-amber-950 px-4 py-3 text-sm text-amber-100">
          {earlyMessage}
        </p>
      ) : null}
      <div className="grid gap-3 landscape:grid-cols-2 md:grid-cols-2 md:items-stretch">
        <section
          className={`flex min-h-[7.5rem] flex-col items-center justify-center rounded-2xl px-4 py-4 text-center shadow-lg transition-colors md:min-h-[18rem] ${bannerClass}`}
          aria-live="assertive"
        >
          {outcome && awaitingId ? (
            <>
              <p className="rounded-md bg-white px-3 py-1 text-lg font-black tracking-widest text-violet-800">
                {FREE_STUDENT_PASS_LABEL}
              </p>
              <p className="mt-3 text-4xl font-black tracking-tight sm:text-5xl">{outcome.holderName}</p>
              <p className="mt-3 text-2xl font-bold text-amber-200">{CHECK_STUDENT_ID_PROMPT}</p>
              <p className="mt-1 text-sm text-white/90">
                Not checked in yet. Confirm only if the ID matches this name.
              </p>
              <div className="mt-4 flex w-full max-w-sm flex-col gap-2">
                <Button type="button" size="lg" disabled={busy}
                  className="bg-white text-base font-bold text-violet-800 hover:bg-violet-100"
                  onClick={() => void resolveIdCheck("confirm")}>
                  ID matches — Confirm check-in
                </Button>
                <div className="grid grid-cols-2 gap-2">
                  <Button type="button" disabled={busy} className="bg-violet-900 text-white hover:bg-violet-950"
                    onClick={() => void resolveIdCheck("cancel")}>
                    Cancel
                  </Button>
                  <Button type="button" disabled={busy} className="bg-red-600 text-white hover:bg-red-700"
                    onClick={() => void resolveIdCheck("revoke")}>
                    Revoke pass
                  </Button>
                </div>
              </div>
            </>
          ) : outcome ? (
            <>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/80">
                {EVENT_CHECK_IN_RESULT_LABEL[outcome.result]}
              </p>
              <p className="mt-1 text-4xl font-black tracking-tight sm:text-5xl">
                {success ? "ADMIT" : "DO NOT ADMIT"}
              </p>
              <p className="mt-2 text-xl font-semibold sm:text-2xl">
                {outcome.holderName || "Unknown ticket"}
              </p>
              {outcome.pass ? <PassCheckInInfo pass={outcome.pass} /> : null}
              {outcome.admitCode ? (
                <p className="mt-1 font-mono text-sm text-white/80">
                  {formatAdmitCodeDisplay(outcome.admitCode)}
                </p>
              ) : null}
              {outcome.result === "already_used" && outcome.checkedInAt ? (
                <p className="mt-2 text-sm text-white/90">
                  Already scanned
                  {outcome.stationLabel ? ` at ${outcome.stationLabel}` : ""}
                  {" · "}
                  {new Date(outcome.checkedInAt).toLocaleTimeString()}
                </p>
              ) : null}
              {outcome.result === "too_early" ? (
                <p className="mt-2 text-sm text-white/90">
                  This ticket stays unused. Scan it again on the event date.
                </p>
              ) : null}
            </>
          ) : (
            <>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-200">
                Ready
              </p>
              <p className="mt-1 text-3xl font-black tracking-tight sm:text-4xl">Scan ticket</p>
              <p className="mt-2 text-sm text-slate-300">
                Use the camera, a plug-in barcode scanner, or type the admit code.
              </p>
            </>
          )}
        </section>

        <section className="flex flex-col rounded-2xl bg-white p-3 text-slate-900">
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            {cameraOn ? (
              <Button
                type="button"
                variant="secondary"
                className="w-full sm:w-auto"
                onClick={stopCamera}
              >
                Stop camera
              </Button>
            ) : (
              <Button
                type="button"
                className="w-full bg-hh-primary text-white sm:w-auto"
                onClick={() => void startCamera()}
              >
                Use camera
              </Button>
            )}
            {busy ? (
              <p className="text-sm text-slate-500">Checking…</p>
            ) : (
              <p className="text-xs text-slate-500">
                Hold the ticket in view. The result stays up for a few seconds.
              </p>
            )}
          </div>
          {cameraErr ? (
            <p className="mt-2 text-sm text-amber-800">{cameraErr}</p>
          ) : null}
          <div
            className={`relative mt-2 aspect-[3/4] max-h-[38dvh] w-full overflow-hidden rounded-xl bg-black sm:aspect-video sm:max-h-none md:aspect-auto md:min-h-[16rem] md:flex-1 ${
              cameraOn ? "" : "flex items-center justify-center"
            }`}
          >
            <video
              ref={videoRef}
              className={`absolute inset-0 h-full w-full object-cover ${cameraOn ? "" : "hidden"}`}
              playsInline
              muted
              autoPlay
            />
            {!cameraOn ? (
              <p className="px-4 text-center text-sm text-slate-300">
                Camera preview appears here.
              </p>
            ) : null}
          </div>
          <canvas ref={canvasRef} className="hidden" />
        </section>
      </div>

      <div className="grid shrink-0 grid-cols-3 gap-2">
        <div className="rounded-xl bg-white/5 px-3 py-2">
          <p className="text-[10px] uppercase tracking-wide text-slate-400">Admitted</p>
          <p className="text-xl font-bold tabular-nums">{admitted}</p>
        </div>
        <div className="rounded-xl bg-white/5 px-3 py-2">
          <p className="text-[10px] uppercase tracking-wide text-slate-400">Still to arrive</p>
          <p className="text-xl font-bold tabular-nums">{remaining}</p>
        </div>
        <div className="rounded-xl bg-white/5 px-3 py-2">
          <p className="text-[10px] uppercase tracking-wide text-slate-400">This scanner</p>
          <p className="truncate text-sm font-semibold">{station.trim() || "No entrance named"}</p>
        </div>
      </div>

      <section className="rounded-2xl bg-white p-3 text-slate-900">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="station-label">Entrance / scanner name</Label>
            <Input
              id="station-label"
              className="mt-1"
              value={station}
              onChange={(e) => {
                const next = e.target.value;
                setStation(next);
                window.localStorage.setItem(`${STATION_KEY}:${campaignId}`, next);
              }}
              placeholder="Main gate, Gym door, Table 2"
            />
          </div>
          <div>
            <Label htmlFor="admit-scan">Scan or type admit code</Label>
            <div className="mt-1 flex gap-2">
              <Input
                id="admit-scan"
                ref={inputRef}
                className="font-mono text-lg"
                value={typed}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                inputMode="text"
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    enqueueScan(typed);
                  }
                }}
                placeholder="Tap to type or use a scanner"
              />
              <Button
                type="button"
                className="shrink-0 whitespace-nowrap bg-hh-primary text-white"
                disabled={!typed.trim()}
                onClick={() => enqueueScan(typed)}
              >
                Check in
              </Button>
            </div>
          </div>
        </div>
        {scanErr ? <p className="mt-2 text-sm text-red-600">{scanErr}</p> : null}
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-semibold">
            Find guest by name or email
          </summary>
          <div className="mt-2">
            <Label htmlFor="guest-lookup">Guest name or email</Label>
            <div className="mt-1 flex gap-2">
              <Input
                id="guest-lookup"
                value={lookup}
                onChange={(e) => setLookup(e.target.value)}
                placeholder="Guest name or email"
              />
              <Button
                type="button"
                variant="secondary"
                disabled={lookup.trim().length < 2}
                onClick={() => {
                  void fetch(
                    `/api/org/event-check-in?campaignId=${encodeURIComponent(campaignId)}&q=${encodeURIComponent(lookup.trim())}`
                  )
                    .then(async (res) => {
                      const data = (await res.json().catch(() => ({}))) as {
                        matches?: LookupMatch[];
                        error?: string;
                      };
                      if (!res.ok) {
                        setScanErr(data.error || "Could not search guests.");
                        return;
                      }
                      setMatches(data.matches ?? []);
                      if (!(data.matches ?? []).length) {
                        setScanErr("No matching tickets on this event.");
                      } else {
                        setScanErr(null);
                      }
                    })
                    .catch(() => setScanErr("Network problem. Try the search again."));
                }}
              >
                Search
              </Button>
            </div>
            {matches.length ? (
              <ul className="mt-2 divide-y rounded-lg border">
                {matches.map((row) => (
                  <li
                    key={row.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
                  >
                    <span>
                      <span className="font-medium">{row.holderName}</span>
                      {row.email ? (
                        <span className="ml-2 text-xs text-slate-500">{row.email}</span>
                      ) : null}
                      <span className="ml-2 font-mono text-xs text-slate-500">
                        {formatAdmitCodeDisplay(row.admitCode)}
                      </span>
                      {row.pass ? (
                        <span className="block">
                          <PassCheckInInfo pass={row.pass} />
                        </span>
                      ) : null}
                    </span>
                    <Button
                      type="button"
                      className="bg-hh-primary text-white"
                      disabled={row.status === "checked_in" || row.status === "void" || awaitingId || isPassLocked(row.pass?.approvalStatus)}
                      onClick={() => enqueueScan(row.admitCode)}
                    >
                      {row.status === "checked_in"
                        ? "Already in"
                        : row.status === "void"
                          ? "Revoked"
                          : isPassLocked(row.pass?.approvalStatus)
                            ? "Locked"
                            : "Check in"}
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </details>
      </section>

      <details className="rounded-2xl bg-white p-3 text-slate-900">
        <summary className="cursor-pointer font-semibold">
          Recent scans ({recent.length})
        </summary>
        <ul className="mt-2 max-h-28 divide-y overflow-y-auto">
          {recent.length === 0 ? (
            <li className="py-2 text-sm text-slate-500">No scans yet.</li>
          ) : (
            recent.map((row) => (
              <li
                key={row.id}
                className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm"
              >
                <span className="font-medium">
                  {row.holder_name || row.scanned_code}
                </span>
                <span
                  className={
                    row.result === "admitted" ? "text-emerald-700" : "text-red-700"
                  }
                >
                  {EVENT_CHECK_IN_RESULT_LABEL[row.result as EventCheckInResult] ??
                    row.result}
                  {row.station_label ? ` · ${row.station_label}` : ""}
                </span>
              </li>
            ))
          )}
        </ul>
      </details>
    </main>
  );
}

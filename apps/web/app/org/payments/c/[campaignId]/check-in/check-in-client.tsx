"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  EVENT_CHECK_IN_RESULT_LABEL,
  eventCheckInSucceeded,
  formatAdmitCodeDisplay,
  parseAdmitScanPayload,
  type EventCheckInResult,
} from "@heart-and-hustle/shared";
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
};

const STATION_KEY = "hh-event-checkin-station";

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
}: {
  campaignId: string;
  brand?: string;
  initialRemaining: number;
  initialAdmitted: number;
  initialRecent: RecentScan[];
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const queueRef = useRef<string[]>([]);
  const busyRef = useRef(false);
  const lastCameraCodeRef = useRef<{ code: string; at: number } | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const [station, setStation] = useState("");
  const [typed, setTyped] = useState("");
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraErr, setCameraErr] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  const [scanErr, setScanErr] = useState<string | null>(null);
  const [remaining, setRemaining] = useState(initialRemaining);
  const [admitted, setAdmitted] = useState(initialAdmitted);
  const [recent, setRecent] = useState<RecentScan[]>(initialRecent);
  const [busy, setBusy] = useState(false);

  const focusScanner = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    if (document.activeElement?.id === "station-label") return;
    el.focus();
  }, []);

  useEffect(() => {
    const saved = window.localStorage.getItem(`${STATION_KEY}:${campaignId}`);
    if (saved) setStation(saved);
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

  const processQueue = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    while (queueRef.current.length > 0) {
      const raw = queueRef.current.shift()!;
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
        if (!res.ok) {
          setScanErr(data.error || "Could not check in this ticket.");
          beep(false);
          continue;
        }
        setScanErr(null);
        setOutcome(data);
        setRemaining(data.remaining);
        setAdmitted(data.admittedCount);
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
        setScanErr("Network problem. Scan again.");
        beep(false);
      }
    }
    busyRef.current = false;
    setBusy(false);
    setTyped("");
    focusScanner();
  }, [campaignId, focusScanner, station]);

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
      await video.play();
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
          } else if (canvas) {
            const ctx = canvas.getContext("2d");
            if (ctx) {
              canvas.width = videoRef.current.videoWidth;
              canvas.height = videoRef.current.videoHeight;
              ctx.drawImage(videoRef.current, 0, 0);
              const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const jsQR = (await import("jsqr")).default;
              const decoded = jsQR(image.data, image.width, image.height);
              raw = decoded?.data ?? null;
            }
          }
          if (raw) {
            const parsed = parseAdmitScanPayload(raw) ?? raw;
            const now = Date.now();
            const last = lastCameraCodeRef.current;
            if (!last || last.code !== parsed || now - last.at > 2500) {
              lastCameraCodeRef.current = { code: parsed, at: now };
              enqueueScan(raw);
            }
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

  const success = outcome ? eventCheckInSucceeded(outcome.result) : null;
  const bannerClass =
    success == null
      ? "bg-slate-900"
      : success
        ? "bg-emerald-600"
        : "bg-red-600";

  return (
    <main className="mx-auto max-w-5xl space-y-5 px-4 py-5">
      <section
        className={`rounded-2xl px-5 py-8 text-center shadow-lg transition-colors ${bannerClass}`}
        aria-live="assertive"
      >
        {outcome ? (
          <>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-white/80">
              {EVENT_CHECK_IN_RESULT_LABEL[outcome.result]}
            </p>
            <p className="mt-2 text-4xl font-black tracking-tight sm:text-5xl">
              {success ? "ADMIT" : "DO NOT ADMIT"}
            </p>
            <p className="mt-3 text-2xl font-semibold">
              {outcome.holderName || "Unknown ticket"}
            </p>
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
          </>
        ) : (
          <>
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-amber-200">
              Ready
            </p>
            <p className="mt-2 text-4xl font-black tracking-tight">Scan ticket</p>
            <p className="mt-3 text-base text-slate-300">
              Use the camera, a plug-in barcode scanner, or type the admit code.
            </p>
          </>
        )}
      </section>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-white/5 px-4 py-3">
          <p className="text-xs uppercase tracking-wide text-slate-400">Admitted</p>
          <p className="text-2xl font-bold tabular-nums">{admitted}</p>
        </div>
        <div className="rounded-xl bg-white/5 px-4 py-3">
          <p className="text-xs uppercase tracking-wide text-slate-400">Still to arrive</p>
          <p className="text-2xl font-bold tabular-nums">{remaining}</p>
        </div>
        <div className="rounded-xl bg-white/5 px-4 py-3">
          <p className="text-xs uppercase tracking-wide text-slate-400">This scanner</p>
          <p className="text-lg font-semibold">{station.trim() || "No entrance named"}</p>
        </div>
      </div>

      <section className="rounded-2xl bg-white p-5 text-slate-900">
        <div className="grid gap-4 sm:grid-cols-2">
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
            <p className="mt-1 text-xs text-slate-500">
              Each co-organizer can scan on their own phone or laptop at the same
              time. Name the entrance so a second scan shows where it was used.
            </p>
          </div>
          <div>
            <Label htmlFor="admit-scan">Scan or type admit code</Label>
            <Input
              id="admit-scan"
              ref={inputRef}
              className="mt-1 font-mono text-lg"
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
              placeholder="Waiting for scanner…"
            />
            <p className="mt-1 text-xs text-slate-500">
              Plug-in grocery-style scanners type the code and press Enter. Keep
              this box selected.
            </p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            type="button"
            className="bg-hh-primary text-white"
            disabled={!typed.trim()}
            onClick={() => enqueueScan(typed)}
          >
            Check in
          </Button>
          {cameraOn ? (
            <Button type="button" variant="secondary" onClick={stopCamera}>
              Stop camera
            </Button>
          ) : (
            <Button type="button" variant="secondary" onClick={() => void startCamera()}>
              Scan with camera
            </Button>
          )}
          {busy ? (
            <p className="self-center text-sm text-slate-500">Checking…</p>
          ) : null}
        </div>
        {scanErr ? <p className="mt-3 text-sm text-red-600">{scanErr}</p> : null}
        {cameraErr ? <p className="mt-3 text-sm text-amber-800">{cameraErr}</p> : null}
        <div className={`mt-4 overflow-hidden rounded-xl bg-black ${cameraOn ? "" : "hidden"}`}>
          <video
            ref={videoRef}
            className="mx-auto max-h-72 w-full object-cover"
            playsInline
            muted
          />
        </div>
        <canvas ref={canvasRef} className="hidden" />
      </section>

      <section className="rounded-2xl bg-white p-5 text-slate-900">
        <h2 className="font-semibold">Recent scans</h2>
        <p className="mt-1 text-sm text-slate-600">
          All entrances share this list. A ticket can be admitted only once.
        </p>
        <ul className="mt-3 divide-y">
          {recent.length === 0 ? (
            <li className="py-3 text-sm text-slate-500">No scans yet.</li>
          ) : (
            recent.map((row) => (
              <li key={row.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm">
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
      </section>
    </main>
  );
}

import {
  LIVE_HIT_LOOKAHEAD_MS,
  LIVE_HIT_MIN_GAP_MS,
  LIVE_HIT_SYNC_LEAD_MS,
} from "@/lib/light-show";

export type LiveBeatHit = {
  seq: number;
  playAtServerMs: number;
  pulseMs: number;
  strength: number;
};

type BeatListener = {
  stop: () => void;
};

export type BeatAudioSource = "computer" | "microphone";

export type BeatHop = {
  flux: number;
  bassFlux?: number;
  rms: number;
};

export function canCaptureComputerAudio(): boolean {
  if (typeof navigator === "undefined") return false;
  if (typeof navigator.mediaDevices?.getDisplayMedia !== "function") return false;
  const ua = navigator.userAgent || "";
  const iPadOs =
    navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1;
  if (/iPhone|iPad|iPod|Android/i.test(ua) || iPadOs) return false;
  const safari = /Safari/i.test(ua) && !/Chrome|Chromium|Edg/i.test(ua);
  if (safari) return false;
  return true;
}

/** Turns raw browser permission errors into something an organizer can act on. */
export function beatCaptureErrorMessage(e: unknown, source: BeatAudioSource): string {
  const name = e && typeof e === "object" && "name" in e ? String(e.name) : "";
  const message = e instanceof Error ? e.message : "";
  const denied = name === "NotAllowedError" || name === "PermissionDeniedError" || /permission denied/i.test(message);
  if (source === "computer") {
    if (denied || !message) return "Chrome needs permission to share the music audio from this computer.";
    return message;
  }
  if (name === "NotFoundError") return "No microphone was found on this device.";
  if (denied || !message) {
    return "Beat Flash needs microphone access. Allow the microphone for this site in your browser settings, then turn the beat microphone on again.";
  }
  return message;
}

export async function captureOrganizerMicStream(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
    video: false,
  });
}

export async function captureOrganizerComputerAudioStream(): Promise<MediaStream> {
  if (!canCaptureComputerAudio()) {
    throw new Error(
      "This browser cannot listen to computer audio. Use Chrome on the same laptop or MacBook, or switch to the microphone."
    );
  }
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: true,
    systemAudio: "include",
  } as DisplayMediaStreamOptions);
  const audioTracks = stream.getAudioTracks();
  if (!audioTracks.length) {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error(
      "No computer audio was shared. In Chrome, choose the music tab and turn on Share tab audio, or share the entire screen and turn on Share system audio."
    );
  }
  for (const track of stream.getVideoTracks()) {
    track.enabled = false;
  }
  return stream;
}

const MIN_BPM = 40;
const MAX_BPM = 180;
const HOP_MS = 12;
const ODF_SECONDS = 3.5;
const TEMPO_MIN_MS = 1200;
const TEMPO_UPDATE_MS = 250;
const DETECT_LATENCY_MS = 28;
const FLUX_WINDOW = 40;
const HIGH_SENSITIVITY_K = 1.02;
const MUSIC_HOLD_MS = 900;
const COMPUTER_SILENCE_RMS = 0.0035;
const RHYTHM_HOLD_BEATS = 1.4;
const TEMPO_SMOOTH = 0.55;
const GRID_MISS_LIMIT = 3;
const WORKLET_URL = "/light-show-beat-worklet.js?v=2";

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? null;
}

export function foldBeatGap(gapMs: number, lockedPeriodMs?: number | null): number {
  let gap = gapMs;
  while (gap > 0 && gap < 333) gap *= 2;
  while (gap > 1500) gap /= 2;
  if (lockedPeriodMs && lockedPeriodMs > 0) {
    if (Math.abs(gap * 2 - lockedPeriodMs) + 8 < Math.abs(gap - lockedPeriodMs)) {
      gap *= 2;
    } else if (
      gap / 2 >= 333 &&
      Math.abs(gap / 2 - lockedPeriodMs) + 8 < Math.abs(gap - lockedPeriodMs)
    ) {
      gap /= 2;
    }
  }
  return gap;
}

export function bpmFromPeriod(periodMs: number): number {
  return Math.round((60000 / periodMs) * 10) / 10;
}

export function nearestBeatDrift(now: number, beatZero: number, period: number): number {
  const phase = ((now - beatZero) % period + period) % period;
  return phase > period / 2 ? phase - period : phase;
}

function dbToLinear(db: number): number {
  if (!Number.isFinite(db)) return 0;
  return Math.pow(10, db / 20);
}

export function kickBandFlux(
  current: Float32Array,
  previous: Float32Array,
  sampleRate: number,
  fftSize: number
): number {
  return bandFlux(current, previous, sampleRate, fftSize, 40, 420, (hz) =>
    hz <= 180 ? 1 : hz <= 280 ? 0.72 : 0.38
  );
}

export function rhythmBandFlux(
  current: Float32Array,
  previous: Float32Array,
  sampleRate: number,
  fftSize: number
): number {
  return bandFlux(current, previous, sampleRate, fftSize, 40, 8000, (hz) =>
    hz <= 180 ? 1 : hz <= 500 ? 0.86 : hz <= 2000 ? 0.7 : 0.34
  );
}

function bandFlux(
  current: Float32Array,
  previous: Float32Array,
  sampleRate: number,
  fftSize: number,
  minHz: number,
  maxHz: number,
  weightForHz: (hz: number) => number
): number {
  const hzPerBin = sampleRate / fftSize;
  const bins = Math.min(current.length, previous.length);
  let flux = 0;
  for (let i = 1; i < bins; i++) {
    const hz = i * hzPerBin;
    if (hz < minHz || hz > maxHz) continue;
    const rise = dbToLinear(current[i] ?? -100) - dbToLinear(previous[i] ?? -100);
    if (rise > 0) flux += rise * weightForHz(hz);
  }
  return flux;
}

export function kickBandDb(
  bins: Float32Array,
  sampleRate: number,
  fftSize: number
): number {
  const hzPerBin = sampleRate / fftSize;
  let sum = 0;
  let count = 0;
  for (let i = 1; i < bins.length; i++) {
    const hz = i * hzPerBin;
    if (hz < 40 || hz > 420) continue;
    const linear = dbToLinear(bins[i] ?? -100);
    sum += linear * linear;
    count += 1;
  }
  const rms = Math.sqrt(sum / Math.max(1, count));
  return 20 * Math.log10(rms + 1e-8);
}

function normalizeOdf(values: number[]): number[] {
  if (!values.length) return [];
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const centered = values.map((value) => Math.max(0, value - mean * 0.85));
  const peak = Math.max(...centered, 0.0001);
  return centered.map((value) => value / peak);
}

export function estimateTempoFromOdf(
  odf: number[],
  hopMs: number
): { periodMs: number; bpm: number; confidence: number } | null {
  if (odf.length < Math.round(TEMPO_MIN_MS / hopMs)) return null;
  const norm = normalizeOdf(odf);
  const minLag = Math.max(2, Math.round(333 / hopMs));
  const maxLag = Math.min(norm.length - 2, Math.round(1500 / hopMs));
  const scores: number[] = [];
  let bestLag = 0;
  let bestScore = 0;
  let scoreSum = 0;
  let scoreCount = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let score = 0;
    for (let i = lag; i < norm.length; i++) {
      score += (norm[i] ?? 0) * (norm[i - lag] ?? 0);
    }
    score /= Math.max(1, norm.length);
    scores[lag] = score;
    scoreSum += score;
    scoreCount += 1;
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }
  if (!bestLag || !scoreCount) return null;
  const meanScore = scoreSum / scoreCount;
  const confidence = meanScore > 0 ? bestScore / meanScore : 0;
  if (confidence < 1.35) return null;

  const halfLag = Math.round(bestLag / 2);
  if (halfLag >= minLag && (scores[halfLag] ?? 0) >= bestScore * 0.72) {
    bestLag = halfLag;
    bestScore = scores[halfLag] ?? bestScore;
  }

  let periodMs = bestLag * hopMs;
  const prev = scores[bestLag - 1] ?? 0;
  const next = scores[bestLag + 1] ?? 0;
  const denom = prev - 2 * bestScore + next;
  if (denom < 0) {
    const shift = (0.5 * (prev - next)) / denom;
    if (Math.abs(shift) < 1) periodMs = (bestLag + shift) * hopMs;
  }
  periodMs = foldBeatGap(periodMs);
  const bpm = bpmFromPeriod(periodMs);
  if (bpm < MIN_BPM || bpm > MAX_BPM) return null;
  return { periodMs, bpm, confidence };
}

export function estimateBeatZeroFromOdf(
  odf: number[],
  hopMs: number,
  periodMs: number,
  nowMs: number
): number | null {
  if (odf.length < 8 || periodMs <= 0) return null;
  const norm = normalizeOdf(odf);
  const periodHops = Math.max(2, Math.round(periodMs / hopMs));
  let bestPhase = 0;
  let bestScore = -1;
  for (let phase = 0; phase < periodHops; phase++) {
    let score = 0;
    let count = 0;
    for (let i = norm.length - 1 - phase; i >= 0; i -= periodHops) {
      score += norm[i] ?? 0;
      count += 1;
    }
    score /= Math.max(1, count);
    if (score > bestScore) {
      bestScore = score;
      bestPhase = phase;
    }
  }
  if (bestScore < 0.12) return null;
  return nowMs - bestPhase * hopMs;
}

function fluxStats(values: number[]): { mean: number; std: number } {
  if (!values.length) return { mean: 0, std: 0 };
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance =
    values.reduce((sum, value) => sum + (value - mean) * (value - mean), 0) /
    values.length;
  return { mean, std: Math.sqrt(Math.max(0, variance)) };
}

function hitFromBeat(input: {
  seq: number;
  beatLocalMs: number;
  now: number;
  clockOffsetMs: number;
  detectLatencyMs: number;
  strength: number;
  predicted: boolean;
}): LiveBeatHit {
  const playAtLocal = input.predicted
    ? input.beatLocalMs
    : input.now - input.detectLatencyMs + LIVE_HIT_SYNC_LEAD_MS;
  return {
    seq: input.seq,
    playAtServerMs: Math.round(playAtLocal + input.clockOffsetMs),
    pulseMs: Math.round(110 + input.strength * 40),
    strength: Math.round(input.strength * 100) / 100,
  };
}

/**
 * Follows the song pulse. Digital computer audio can lock the beat and send
 * each flash early enough for phones to light on time.
 */
export function createLiveBeatTracker(input: {
  source: BeatAudioSource;
  hopMs?: number;
  clockOffsetMs: () => number;
  detectLatencyMs?: number;
}) {
  const detectLatencyMs = input.detectLatencyMs ?? DETECT_LATENCY_MS;
  const odf: number[] = [];
  const fluxWindow: number[] = [];
  let hopMs = input.hopMs ?? HOP_MS;
  let lastHopAt = 0;
  let lastTempoAt = 0;
  let lockedBpm = 0;
  let beatZeroLocal = 0;
  let lockMisses = 0;
  let offGridOnsets = 0;
  let noiseFloor = input.source === "computer" ? 0.0008 : 0.01;
  let prevFlux = 0;
  let prev2Flux = 0;
  let prevBass = 0;
  let prev2Bass = 0;
  let lastHitAt = 0;
  let lastEmittedBeat = 0;
  let lastMusicAt = 0;
  let lastOnsetAt = 0;
  let lastBassAt = 0;
  let seq = 0;

  const musicIsActive = (now: number, rms: number, onset: boolean) => {
    if (input.source === "computer") {
      if (rms >= COMPUTER_SILENCE_RMS) {
        lastMusicAt = now;
        return true;
      }
      return now - lastMusicAt <= MUSIC_HOLD_MS;
    }
    if (onset || rms > noiseFloor * 1.8) lastMusicAt = now;
    return now - lastOnsetAt <= MUSIC_HOLD_MS || now - lastMusicAt <= 450;
  };

  const lockFromOdf = (now: number) => {
    const tempo = estimateTempoFromOdf(odf, hopMs);
    if (!tempo) {
      lockMisses += 1;
      if (lockMisses >= 2) {
        lockedBpm = 0;
        beatZeroLocal = 0;
        offGridOnsets = 0;
      }
      return;
    }
    const beatZero = estimateBeatZeroFromOdf(odf, hopMs, tempo.periodMs, now);
    if (beatZero == null) return;
    lockMisses = 0;
    if (!lockedBpm) {
      lockedBpm = tempo.bpm;
      beatZeroLocal = beatZero;
      return;
    }
    lockedBpm =
      Math.round((lockedBpm * TEMPO_SMOOTH + tempo.bpm * (1 - TEMPO_SMOOTH)) * 10) / 10;
    const period = 60000 / lockedBpm;
    const drift = nearestBeatDrift(beatZero, beatZeroLocal, period);
    beatZeroLocal += drift * 0.45;
  };

  const dropLock = () => {
    lockedBpm = 0;
    beatZeroLocal = 0;
    offGridOnsets = 0;
    lockMisses = 0;
  };

  const emit = (
    now: number,
    beatLocalMs: number,
    strength: number,
    predicted: boolean
  ): LiveBeatHit => {
    seq += 1;
    lastHitAt = now;
    lastEmittedBeat = beatLocalMs;
    return hitFromBeat({
      seq,
      beatLocalMs,
      now,
      clockOffsetMs: input.clockOffsetMs(),
      detectLatencyMs,
      strength,
      predicted,
    });
  };

  return {
    lockedBpm: () => lockedBpm,
    pushHop(now: number, hop: BeatHop): LiveBeatHit[] {
      if (lastHopAt) {
        hopMs = hopMs * 0.85 + Math.max(8, now - lastHopAt) * 0.15;
      }
      lastHopAt = now;
      const flux = Math.max(0, hop.flux);
      const bass = Math.max(0, hop.bassFlux ?? 0);
      const rms = Math.max(0, hop.rms);
      const combined = flux + bass * 0.85;
      if (rms < noiseFloor) noiseFloor += (rms - noiseFloor) * 0.35;
      else if (rms < noiseFloor + (input.source === "computer" ? 0.01 : 0.04)) {
        noiseFloor += 0.04 * noiseFloor * (hopMs / 1000);
      }

      fluxWindow.push(combined);
      if (fluxWindow.length > FLUX_WINDOW) fluxWindow.shift();
      odf.push(combined);
      const odfLimit = Math.round((ODF_SECONDS * 1000) / Math.max(8, hopMs));
      if (odf.length > odfLimit) odf.shift();

      if (!lockedBpm || now - lastTempoAt >= TEMPO_UPDATE_MS) {
        lastTempoAt = now;
        lockFromOdf(now);
      }

      const stats = fluxStats(fluxWindow);
      const threshold = Math.max(
        input.source === "computer" ? 0.00018 : 0.00022,
        stats.mean + HIGH_SENSITIVITY_K * stats.std
      );
      const peak = prevFlux > prev2Flux && prevFlux >= combined && prevFlux > threshold;
      const bassPeak =
        prevBass > prev2Bass && prevBass >= bass && prevBass > Math.max(0.08, threshold * 0.45);
      const onset =
        (peak || bassPeak) && now - lastOnsetAt >= LIVE_HIT_MIN_GAP_MS * 0.55;
      if (onset) lastOnsetAt = now;
      if (bassPeak || bass > Math.max(0.12, threshold * 0.6)) lastBassAt = now;
      const active = musicIsActive(now, rms, onset);
      const hits: LiveBeatHit[] = [];

      if (lockedBpm && beatZeroLocal && active) {
        const period = 60000 / lockedBpm;
        const rhythmWindow = Math.max(LIVE_HIT_MIN_GAP_MS, period * RHYTHM_HOLD_BEATS);
        const rhythmic =
          now - lastOnsetAt <= rhythmWindow || now - lastBassAt <= rhythmWindow;
        let nextBeat = beatZeroLocal;
        const minNext = Math.max(lastEmittedBeat + period * 0.55, now - 40);
        while (nextBeat < minNext) nextBeat += period;
        if (onset) {
          const drift = nearestBeatDrift(now, beatZeroLocal, period);
          if (Math.abs(drift) <= period * 0.22) {
            beatZeroLocal += drift * 0.4;
            offGridOnsets = 0;
          } else {
            offGridOnsets += 1;
            if (offGridOnsets >= GRID_MISS_LIMIT) dropLock();
          }
        }
        if (
          rhythmic &&
          lockedBpm &&
          nextBeat - now <= LIVE_HIT_LOOKAHEAD_MS &&
          nextBeat - lastEmittedBeat >= LIVE_HIT_MIN_GAP_MS
        ) {
          const strength = Math.max(
            0.35,
            Math.min(1, (prevFlux - threshold) / Math.max(threshold, 0.0001))
          );
          hits.push(emit(now, nextBeat, strength, true));
        }
      } else if (
        onset &&
        active &&
        now - lastHitAt >= LIVE_HIT_MIN_GAP_MS
      ) {
        const strength = Math.max(
          0,
          Math.min(1, (prevFlux - threshold) / Math.max(threshold, 0.0001))
        );
        hits.push(emit(now, now, strength, false));
      }

      prev2Flux = prevFlux;
      prevFlux = combined;
      prev2Bass = prevBass;
      prevBass = bass;
      return hits;
    },
  };
}

async function loadBeatWorklet(ctx: AudioContext): Promise<boolean> {
  if (!ctx.audioWorklet) return false;
  try {
    await ctx.audioWorklet.addModule(WORKLET_URL);
    return true;
  } catch {
    return false;
  }
}

function keepAudioContextAlive(ctx: AudioContext): () => void {
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  gain.gain.value = 0.00001;
  oscillator.connect(gain);
  gain.connect(ctx.destination);
  oscillator.start();
  const resume = () => {
    if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
  };
  document.addEventListener("visibilitychange", resume);
  ctx.addEventListener("statechange", resume);
  return () => {
    document.removeEventListener("visibilitychange", resume);
    ctx.removeEventListener("statechange", resume);
    try {
      oscillator.stop();
    } catch {
      /* already stopped */
    }
    oscillator.disconnect();
    gain.disconnect();
  };
}

/**
 * Organizer-device hit detector.
 * Audio stays on this device. Only flash hits leave the page.
 */
export async function startOrganizerBeatListen(input: {
  stream: MediaStream;
  source?: BeatAudioSource;
  clockOffsetMs: () => number;
  detectLatencyMs?: number;
  onHit: (hit: LiveBeatHit) => void;
  onTick?: () => void;
  onError: (message: string) => void;
  onEnded?: () => void;
}): Promise<BeatListener> {
  const stream = input.stream;
  if (!stream.getAudioTracks().length) {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error("This browser cannot listen for the beat.");
  }
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error("This browser cannot listen for the beat.");
  }

  const ctx = new AudioCtx();
  await ctx.resume();
  const audioOrigin = ctx.currentTime;
  const wallOrigin = Date.now();
  const nowMs = (audioTime = ctx.currentTime) =>
    wallOrigin + (audioTime - audioOrigin) * 1000;
  const sourceNode = ctx.createMediaStreamSource(stream);
  const mute = ctx.createGain();
  mute.gain.value = 0;
  mute.connect(ctx.destination);
  const stopKeepAlive = keepAudioContextAlive(ctx);
  const tracker = createLiveBeatTracker({
    source: input.source ?? "microphone",
    clockOffsetMs: input.clockOffsetMs,
    detectLatencyMs: input.detectLatencyMs,
  });

  let stopped = false;
  let raf = 0;
  let hopTimer = 0;
  const handleEnded = () => {
    if (stopped) return;
    input.onEnded?.();
  };
  for (const track of stream.getTracks()) {
    track.addEventListener("ended", handleEnded);
  }

  const emitHits = (now: number, hop: BeatHop) => {
    if (stopped) return;
    input.onTick?.();
    for (const hit of tracker.pushHop(now, hop)) input.onHit(hit);
  };

  const workletReady = await loadBeatWorklet(ctx);
  if (workletReady) {
    const worklet = new AudioWorkletNode(ctx, "light-show-beat", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
    worklet.port.onmessage = (event: MessageEvent<{
      type?: string;
      currentTime?: number;
      flux?: number;
      bassFlux?: number;
      rms?: number;
    }>) => {
      const data = event.data;
      if (data?.type !== "hop") return;
      emitHits(nowMs(data.currentTime), {
        flux: Number(data.flux) || 0,
        bassFlux: Number(data.bassFlux) || 0,
        rms: Number(data.rms) || 0,
      });
    };
    sourceNode.connect(worklet);
    worklet.connect(mute);
    return {
      stop: () => {
        stopped = true;
        worklet.port.onmessage = null;
        for (const track of stream.getTracks()) {
          track.removeEventListener("ended", handleEnded);
        }
        sourceNode.disconnect();
        worklet.disconnect();
        mute.disconnect();
        stopKeepAlive();
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close().catch(() => undefined);
      },
    };
  }

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0;
  sourceNode.connect(analyser);
  analyser.connect(mute);
  const bins = new Float32Array(analyser.frequencyBinCount);
  const previousBins = new Float32Array(analyser.frequencyBinCount);
  previousBins.fill(-100);
  let primed = false;
  let lastHopAt = nowMs();

  const tick = () => {
    if (stopped) return;
    const now = nowMs();
    const elapsed = now - lastHopAt;
    if (elapsed >= HOP_MS) {
      lastHopAt = now;
      analyser.getFloatFrequencyData(bins);
      const flux = primed
        ? rhythmBandFlux(bins, previousBins, ctx.sampleRate, analyser.fftSize)
        : 0;
      const bassFlux = primed
        ? kickBandFlux(bins, previousBins, ctx.sampleRate, analyser.fftSize)
        : 0;
      const kickDb = kickBandDb(bins, ctx.sampleRate, analyser.fftSize);
      previousBins.set(bins);
      primed = true;
      emitHits(now, {
        flux,
        bassFlux,
        rms: dbToLinear(kickDb),
      });
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  hopTimer = window.setInterval(tick, HOP_MS);

  return {
    stop: () => {
      stopped = true;
      cancelAnimationFrame(raf);
      window.clearInterval(hopTimer);
      for (const track of stream.getTracks()) {
        track.removeEventListener("ended", handleEnded);
      }
      sourceNode.disconnect();
      analyser.disconnect();
      mute.disconnect();
      stopKeepAlive();
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close().catch(() => undefined);
    },
  };
}

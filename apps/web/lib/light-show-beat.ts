import {
  LIVE_HIT_MIN_GAP_MS,
  LIVE_HIT_SYNC_LEAD_MS,
  type BeatSensitivity,
} from "@/lib/light-show";

export type LiveBeatHit = {
  seq: number;
  playAtServerMs: number;
  pulseMs: number;
  strength: number;
};

export type BeatListenMeter = {
  level: number;
  gated: boolean;
  hit: boolean;
};

type BeatListener = {
  stop: () => void;
};

const MIN_BPM = 40;
const MAX_BPM = 180;
const HOP_MS = 12;
const ODF_SECONDS = 6;
const TEMPO_UPDATE_MS = 700;
const DETECT_LATENCY_MS = 28;
const FLUX_WINDOW = 40;
const GATE_MARGIN_DB = 4;

const SENSITIVITY_K: Record<BeatSensitivity, number> = {
  low: 2.2,
  medium: 1.65,
  high: 1.25,
};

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
  const hzPerBin = sampleRate / fftSize;
  const bins = Math.min(current.length, previous.length);
  let flux = 0;
  for (let i = 1; i < bins; i++) {
    const hz = i * hzPerBin;
    if (hz < 40 || hz > 420) continue;
    const weight = hz <= 180 ? 1 : hz <= 280 ? 0.72 : 0.38;
    const rise = dbToLinear(current[i] ?? -100) - dbToLinear(previous[i] ?? -100);
    if (rise > 0) flux += rise * weight;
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
  if (odf.length < Math.round(2800 / hopMs)) return null;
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

/**
 * Organizer-device microphone hit detector.
 * Audio stays on this device. Only flash hits leave the page.
 */
export async function startOrganizerBeatListen(input: {
  clockOffsetMs: () => number;
  sensitivity: () => BeatSensitivity;
  onHit: (hit: LiveBeatHit) => void;
  onMeter?: (meter: BeatListenMeter) => void;
  onError: (message: string) => void;
}): Promise<BeatListener> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
    video: false,
  });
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
  const nowMs = () => wallOrigin + (ctx.currentTime - audioOrigin) * 1000;

  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0;
  source.connect(analyser);

  const bins = new Float32Array(analyser.frequencyBinCount);
  const previousBins = new Float32Array(analyser.frequencyBinCount);
  previousBins.fill(-100);
  const odf: number[] = [];
  const fluxWindow: number[] = [];
  let hopMs = HOP_MS;
  let lastHopAt = nowMs();
  let lastTempoAt = 0;
  let lastMeterAt = 0;
  let lockedBpm = 0;
  let beatZeroLocal = 0;
  let noiseFloorDb = -70;
  let prevFlux = 0;
  let prev2Flux = 0;
  let lastHitAt = 0;
  let seq = 0;
  let raf = 0;
  let stopped = false;
  let primed = false;

  const lockFromOdf = (now: number) => {
    const tempo = estimateTempoFromOdf(odf, hopMs);
    if (!tempo) return;
    const beatZero = estimateBeatZeroFromOdf(odf, hopMs, tempo.periodMs, now);
    if (beatZero == null) return;
    if (!lockedBpm) {
      lockedBpm = tempo.bpm;
      beatZeroLocal = beatZero;
      return;
    }
    lockedBpm = Math.round((lockedBpm * 0.8 + tempo.bpm * 0.2) * 10) / 10;
    const period = 60000 / lockedBpm;
    const drift = nearestBeatDrift(beatZero, beatZeroLocal, period);
    beatZeroLocal += drift * 0.28;
  };

  const tick = () => {
    if (stopped) return;
    const now = nowMs();
    const elapsed = now - lastHopAt;
    if (elapsed >= HOP_MS) {
      hopMs = hopMs * 0.85 + elapsed * 0.15;
      lastHopAt = now;
      analyser.getFloatFrequencyData(bins);
      const kickDb = kickBandDb(bins, ctx.sampleRate, analyser.fftSize);
      if (kickDb < noiseFloorDb) {
        noiseFloorDb += (kickDb - noiseFloorDb) * 0.35;
      } else if (kickDb < noiseFloorDb + 8) {
        noiseFloorDb += 0.12 * (hopMs / 1000);
      }
      const gated = kickDb < noiseFloorDb + GATE_MARGIN_DB;
      const flux = primed
        ? kickBandFlux(bins, previousBins, ctx.sampleRate, analyser.fftSize)
        : 0;
      previousBins.set(bins);
      primed = true;

      fluxWindow.push(flux);
      if (fluxWindow.length > FLUX_WINDOW) fluxWindow.shift();
      odf.push(flux);
      const odfLimit = Math.round((ODF_SECONDS * 1000) / Math.max(8, hopMs));
      if (odf.length > odfLimit) odf.shift();

      if (now - lastTempoAt >= TEMPO_UPDATE_MS) {
        lastTempoAt = now;
        lockFromOdf(now);
      }

      const stats = fluxStats(fluxWindow);
      const sensitivity = SENSITIVITY_K[input.sensitivity()] ?? SENSITIVITY_K.medium;
      const threshold = Math.max(0.00035, stats.mean + sensitivity * stats.std);
      const peak = prevFlux > prev2Flux && prevFlux >= flux && prevFlux > threshold;
      let fired = false;
      if (!gated && peak && now - lastHitAt >= LIVE_HIT_MIN_GAP_MS) {
        let accept = !lockedBpm || !beatZeroLocal;
        if (lockedBpm && beatZeroLocal) {
          const period = 60000 / lockedBpm;
          const drift = nearestBeatDrift(now, beatZeroLocal, period);
          const onGrid = Math.abs(drift) <= period * 0.22;
          const strong = prevFlux > threshold * 1.55;
          accept = onGrid || strong;
          if (accept && onGrid) beatZeroLocal += drift * 0.24;
        }
        if (accept) {
          lastHitAt = now;
          seq += 1;
          fired = true;
          const strength = Math.max(
            0,
            Math.min(1, (prevFlux - threshold) / Math.max(threshold, 0.0001))
          );
          input.onHit({
            seq,
            playAtServerMs: Math.round(
              now -
                DETECT_LATENCY_MS +
                input.clockOffsetMs() +
                LIVE_HIT_SYNC_LEAD_MS
            ),
            pulseMs: Math.round(105 + strength * 55),
            strength: Math.round(strength * 100) / 100,
          });
        }
      }
      prev2Flux = prevFlux;
      prevFlux = flux;

      if (input.onMeter && now - lastMeterAt >= 80) {
        lastMeterAt = now;
        const level = Math.max(0, Math.min(1, (kickDb + 70) / 50));
        input.onMeter({ level, gated, hit: fired });
      }
    }

    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  return {
    stop: () => {
      stopped = true;
      cancelAnimationFrame(raf);
      source.disconnect();
      analyser.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close().catch(() => undefined);
    },
  };
}

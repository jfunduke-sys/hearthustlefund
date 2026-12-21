import {
  BEAT_FLASH_MAX_BPM,
  INTRO_ENVELOPE_HZ,
  INTRO_MATCH_SECONDS,
  type IntroBeatMap,
} from "@/lib/light-show";
import { bpmFromPeriod, foldBeatGap, median } from "@/lib/light-show-beat";

const MIN_BPM = 40;
const MAX_INTRO_MS = 10 * 60 * 1000;
const MAX_BEATS = 2400;
const ONSET_HOP_MS = 10;
const MATCH_HOP_MS = 1000 / INTRO_ENVELOPE_HZ;
const DETECT_LATENCY_MS = 40;

export type IntroAnalysis = IntroBeatMap & {
  fileName: string;
};

function mixToMono(buffer: AudioBuffer): Float32Array {
  const length = buffer.length;
  const mixed = new Float32Array(length);
  const channels = Math.max(1, buffer.numberOfChannels);
  for (let c = 0; c < channels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) mixed[i] += data[i] ?? 0;
  }
  if (channels > 1) {
    for (let i = 0; i < length; i++) mixed[i] /= channels;
  }
  return mixed;
}

function hopRms(samples: Float32Array, start: number, size: number): number {
  const end = Math.min(samples.length, start + size);
  if (end <= start) return 0;
  let sum = 0;
  for (let i = start; i < end; i++) {
    const value = samples[i] ?? 0;
    sum += value * value;
  }
  return Math.sqrt(sum / (end - start));
}

function normalizeEnvelope(values: number[]): number[] {
  const peak = Math.max(...values, 0.0001);
  return values.map((value) => Math.round((value / peak) * 1000) / 1000);
}

function envelopeFromPcm(
  samples: Float32Array,
  sampleRate: number,
  hopMs: number,
  maxMs?: number
): number[] {
  const hop = Math.max(1, Math.round(sampleRate * (hopMs / 1000)));
  const limit = Math.min(
    samples.length,
    maxMs != null ? Math.round(sampleRate * (maxMs / 1000)) : samples.length
  );
  const values: number[] = [];
  for (let start = 0; start < limit; start += hop) {
    values.push(hopRms(samples, start, hop));
  }
  return values;
}

function onsetTimesMs(envelope: number[], hopMs: number): number[] {
  if (envelope.length < 8) return [];
  const onsets: number[] = [];
  let avg = envelope[0] ?? 0;
  for (let i = 2; i < envelope.length; i++) {
    const current = envelope[i] ?? 0;
    const previous = envelope[i - 1] ?? 0;
    avg = avg * 0.92 + current * 0.08;
    const rise = current - previous;
    if (rise > Math.max(0.02, avg * 0.28) && current > avg * 1.18) {
      const time = i * hopMs;
      const last = onsets[onsets.length - 1];
      if (last == null || time - last >= 220) onsets.push(time);
    }
  }
  return onsets;
}

function estimatePeriodMs(onsets: number[]): number | null {
  if (onsets.length < 6) return null;
  const gaps = onsets
    .slice(1)
    .map((time, index) => foldBeatGap(time - onsets[index]!))
    .filter((gap) => gap >= 333 && gap <= 1500);
  const gap = median(gaps);
  if (!gap) return null;
  const steady = gaps.filter((value) => Math.abs(value - gap) <= gap * 0.14);
  if (steady.length < Math.ceil(gaps.length * 0.6)) return null;
  return gap;
}

function thinBeats(times: number[]): number[] {
  const minGap = 60000 / BEAT_FLASH_MAX_BPM;
  const kept: number[] = [];
  for (const time of times) {
    const last = kept[kept.length - 1];
    if (last == null || time - last >= minGap - 1) kept.push(Math.round(time));
  }
  return kept.slice(0, MAX_BEATS);
}

function buildBeatTimes(
  onsets: number[],
  periodMs: number,
  durationMs: number
): number[] {
  const firstOnset = onsets[0] ?? 0;
  let beat = firstOnset;
  while (beat - periodMs >= 0) beat -= periodMs;
  const times: number[] = [];
  while (beat <= durationMs + 20) {
    if (beat >= 0) {
      const nearby = onsets.find((onset) => Math.abs(onset - beat) <= periodMs * 0.18);
      times.push(nearby ?? beat);
    }
    beat += periodMs;
  }
  return thinBeats(times);
}

export function analyzeIntroPcm(
  samples: Float32Array,
  sampleRate: number,
  fileName: string
): IntroAnalysis {
  if (!samples.length || sampleRate < 8000) {
    throw new Error("That audio file could not be read.");
  }
  const durationMs = Math.round((samples.length / sampleRate) * 1000);
  if (durationMs < 4000) {
    throw new Error("Use a song that is at least 4 seconds long.");
  }
  if (durationMs > MAX_INTRO_MS) {
    throw new Error("Use a song that is 10 minutes or shorter.");
  }

  const onsetEnvelope = envelopeFromPcm(samples, sampleRate, ONSET_HOP_MS);
  const onsets = onsetTimesMs(onsetEnvelope, ONSET_HOP_MS);
  const periodMs = estimatePeriodMs(onsets);
  if (!periodMs) {
    throw new Error("Could not find a steady beat in that song. Try a clearer track.");
  }
  const bpm = bpmFromPeriod(periodMs);
  if (bpm < MIN_BPM || bpm > BEAT_FLASH_MAX_BPM) {
    throw new Error("That song's beat is outside the flashlight range.");
  }
  const beatTimesMs = buildBeatTimes(onsets, periodMs, durationMs);
  if (beatTimesMs.length < 4) {
    throw new Error("Could not build a beat map for that song.");
  }
  const matchEnvelope = normalizeEnvelope(
    envelopeFromPcm(samples, sampleRate, MATCH_HOP_MS, INTRO_MATCH_SECONDS * 1000)
  );
  return {
    fileName,
    durationMs,
    bpm,
    beatTimesMs,
    matchEnvelope,
  };
}

export async function analyzeIntroFile(file: File): Promise<IntroAnalysis> {
  if (file.size > 20 * 1024 * 1024) {
    throw new Error("Use an audio file that is 20 MB or smaller.");
  }
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) throw new Error("This browser cannot read that audio file.");
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData((await file.arrayBuffer()).slice(0));
    return analyzeIntroPcm(mixToMono(decoded), decoded.sampleRate, file.name);
  } catch (e: unknown) {
    if (e instanceof Error && e.message.startsWith("Use ")) throw e;
    if (e instanceof Error && e.message.startsWith("Could not")) throw e;
    if (e instanceof Error && e.message.startsWith("That ")) throw e;
    throw new Error("Could not read that audio file. Try MP3, M4A, or WAV.");
  } finally {
    void ctx.close().catch(() => undefined);
  }
}

function pearson(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 12) return 0;
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < n; i++) {
    sumA += a[i] ?? 0;
    sumB += b[i] ?? 0;
  }
  const meanA = sumA / n;
  const meanB = sumB / n;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const da = (a[i] ?? 0) - meanA;
    const db = (b[i] ?? 0) - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const den = Math.sqrt(denA * denB);
  return den > 0 ? num / den : 0;
}

export function findIntroStartOffsetMs(
  liveEnvelope: number[],
  template: number[]
): { offsetMs: number; score: number } | null {
  const minMatch = Math.round(INTRO_ENVELOPE_HZ * 1.4);
  if (liveEnvelope.length < minMatch || template.length < minMatch) return null;
  const matchLen = Math.min(template.length, Math.round(INTRO_ENVELOPE_HZ * 2.4));
  let bestScore = 0;
  let bestLag = 0;
  const maxLag = liveEnvelope.length - minMatch;
  for (let lag = 0; lag <= maxLag; lag++) {
    const liveSlice = liveEnvelope.slice(lag, lag + matchLen);
    const templateSlice = template.slice(0, liveSlice.length);
    const score = pearson(liveSlice, templateSlice);
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }
  if (bestScore < 0.58) return null;
  return {
    offsetMs: Math.round(bestLag * MATCH_HOP_MS),
    score: bestScore,
  };
}

export async function startIntroSongListen(input: {
  matchEnvelope: number[];
  clockOffsetMs: () => number;
  onLock: (songStartServerMs: number) => void;
  onError: (message: string) => void;
}): Promise<{ stop: () => void }> {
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
    stream.getTracks().forEach((track) => track.stop());
    throw new Error("This browser cannot listen for the song.");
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
  const wave = new Uint8Array(analyser.fftSize);
  const liveEnvelope: number[] = [];
  const listenStartedAt = nowMs();
  let lastHopAt = listenStartedAt;
  let locked = false;
  let raf = 0;
  let stopped = false;
  let stableHits = 0;
  let lastOffset = -1;

  const tick = () => {
    if (stopped || locked) return;
    const now = nowMs();
    if (now - lastHopAt >= MATCH_HOP_MS) {
      lastHopAt = now;
      analyser.getByteTimeDomainData(wave);
      let sum = 0;
      for (let i = 0; i < wave.length; i++) {
        const centered = ((wave[i] ?? 128) - 128) / 128;
        sum += centered * centered;
      }
      liveEnvelope.push(Math.sqrt(sum / wave.length));
      if (liveEnvelope.length > INTRO_ENVELOPE_HZ * 20) liveEnvelope.shift();
      const normalized = normalizeEnvelope(liveEnvelope);
      const match = findIntroStartOffsetMs(normalized, input.matchEnvelope);
      if (match) {
        if (Math.abs(match.offsetMs - lastOffset) <= 40) stableHits += 1;
        else stableHits = 1;
        lastOffset = match.offsetMs;
        if (stableHits >= 2) {
          locked = true;
          const songStartLocal = listenStartedAt + match.offsetMs;
          input.onLock(
            Math.round(songStartLocal - DETECT_LATENCY_MS + input.clockOffsetMs())
          );
          return;
        }
      } else {
        stableHits = 0;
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
      stream.getTracks().forEach((track) => track.stop());
      void ctx.close().catch(() => undefined);
    },
  };
}

export type BeatListenUpdate = {
  bpm: number;
  beatZeroServerMs: number;
};

type BeatListener = {
  stop: () => void;
};

const MIN_BPM = 40;
const MAX_BPM = 180;
const MIN_ONSETS_TO_LOCK = 6;
const LOCK_SEND_MS = 80;
const LOST_BEAT_MS = 8000;
const DETECT_LATENCY_MS = 18;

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

export function steadyBeatFromOnsets(
  onsets: number[]
): { bpm: number; beatZero: number } | null {
  if (onsets.length < MIN_ONSETS_TO_LOCK) return null;
  const gaps = onsets
    .slice(1)
    .map((time, index) => foldBeatGap(time - onsets[index]!))
    .filter((gap) => gap >= 333 && gap <= 1500);
  if (gaps.length < MIN_ONSETS_TO_LOCK - 1) return null;
  const gap = median(gaps);
  if (!gap) return null;
  const steady = gaps.filter((value) => Math.abs(value - gap) <= gap * 0.12);
  if (steady.length < Math.ceil(gaps.length * 0.7)) return null;
  const bpm = bpmFromPeriod(gap);
  if (bpm < MIN_BPM || bpm > MAX_BPM) return null;
  return { bpm, beatZero: onsets[onsets.length - 1]! };
}

export function nearestBeatDrift(now: number, beatZero: number, period: number): number {
  const phase = ((now - beatZero) % period + period) % period;
  return phase > period / 2 ? phase - period : phase;
}

function timeDomainRms(samples: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const centered = (samples[i] ?? 128) - 128;
    sum += centered * centered;
  }
  return Math.sqrt(sum / Math.max(1, samples.length));
}

function bandAverage(bins: Uint8Array, start: number, end: number): number {
  const from = Math.max(0, start);
  const to = Math.min(bins.length, end);
  if (to <= from) return 0;
  let sum = 0;
  for (let i = from; i < to; i++) sum += bins[i] ?? 0;
  return sum / (to - from);
}

/**
 * Organizer-device microphone beat tracker.
 * Audio stays on this device. Only BPM and beat timing leave the page.
 */
export async function startOrganizerBeatListen(input: {
  clockOffsetMs: () => number;
  onUpdate: (update: BeatListenUpdate) => void;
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
  const highpass = ctx.createBiquadFilter();
  highpass.type = "highpass";
  highpass.frequency.value = 55;
  highpass.Q.value = 0.7;
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = "lowpass";
  lowpass.frequency.value = 180;
  lowpass.Q.value = 0.7;
  const kickAnalyser = ctx.createAnalyser();
  kickAnalyser.fftSize = 1024;
  kickAnalyser.smoothingTimeConstant = 0;
  const roomAnalyser = ctx.createAnalyser();
  roomAnalyser.fftSize = 1024;
  roomAnalyser.smoothingTimeConstant = 0.1;
  source.connect(highpass);
  highpass.connect(lowpass);
  lowpass.connect(kickAnalyser);
  source.connect(roomAnalyser);

  const kickWave = new Uint8Array(kickAnalyser.fftSize);
  const roomBins = new Uint8Array(roomAnalyser.frequencyBinCount);
  const kickHistory: number[] = [];
  const onsets: number[] = [];
  const lockedGaps: number[] = [];
  let lastOnset = 0;
  let lastKickEnergy = 0;
  let lockedBpm = 0;
  let beatZeroLocal = 0;
  let lastOnGridKick = 0;
  let raf = 0;
  let stopped = false;
  let lastSent = 0;
  const hzPerBin = ctx.sampleRate / roomAnalyser.fftSize;
  const crowdStartBin = Math.max(4, Math.ceil(400 / hzPerBin));

  const publish = (now: number) => {
    if (!lockedBpm || !beatZeroLocal) return;
    if (now - lastSent < LOCK_SEND_MS) return;
    lastSent = now;
    input.onUpdate({
      bpm: lockedBpm,
      beatZeroServerMs: Math.round(
        beatZeroLocal - DETECT_LATENCY_MS + input.clockOffsetMs()
      ),
    });
  };

  const tick = () => {
    if (stopped) return;
    kickAnalyser.getByteTimeDomainData(kickWave);
    roomAnalyser.getByteFrequencyData(roomBins);
    const kickEnergy = timeDomainRms(kickWave);
    const crowdEnergy = bandAverage(roomBins, crowdStartBin, roomBins.length);
    const roomEnergy = bandAverage(roomBins, 1, roomBins.length);
    kickHistory.push(kickEnergy);
    if (kickHistory.length > 64) kickHistory.shift();
    const kickAvg =
      kickHistory.reduce((sum, n) => sum + n, 0) / Math.max(1, kickHistory.length);
    const now = nowMs();
    const kickRise = kickEnergy - lastKickEnergy;
    lastKickEnergy = kickEnergy;
    const kickShare = kickEnergy / Math.max(1, roomEnergy);
    const musicLike = kickShare >= 0.18 && kickEnergy >= crowdEnergy * 0.55;
    const minGap = lockedBpm > 0 ? Math.max(260, (60000 / lockedBpm) * 0.5) : 220;
    const onset =
      kickHistory.length > 12 &&
      musicLike &&
      kickRise > 2.4 &&
      kickEnergy > Math.max(6, kickAvg * 1.32) &&
      now - lastOnset > minGap;

    if (onset) {
      lastOnset = now;
      if (lockedBpm && beatZeroLocal) {
        const period = 60000 / lockedBpm;
        const drift = nearestBeatDrift(now, beatZeroLocal, period);
        if (Math.abs(drift) <= period * 0.22) {
          beatZeroLocal += drift * 0.28;
          lastOnGridKick = now;
          const previousKick = onsets[onsets.length - 1];
          onsets.push(now);
          if (onsets.length > 16) onsets.shift();
          if (previousKick) {
            const folded = foldBeatGap(now - previousKick, period);
            if (folded >= 333 && folded <= 1500) {
              lockedGaps.push(folded);
              if (lockedGaps.length > 8) lockedGaps.shift();
              const gap = median(lockedGaps);
              if (gap) {
                const measured = bpmFromPeriod(gap);
                if (measured >= MIN_BPM && measured <= MAX_BPM) {
                  lockedBpm =
                    Math.round((lockedBpm * 0.82 + measured * 0.18) * 10) / 10;
                }
              }
            }
          }
        }
      } else {
        onsets.push(now);
        if (onsets.length > 16) onsets.shift();
        const locked = steadyBeatFromOnsets(onsets);
        if (locked) {
          lockedBpm = locked.bpm;
          beatZeroLocal = locked.beatZero;
          lastOnGridKick = now;
          lockedGaps.length = 0;
        }
      }
    }

    if (lockedBpm && lastOnGridKick && now - lastOnGridKick > LOST_BEAT_MS) {
      lockedBpm = 0;
      beatZeroLocal = 0;
      onsets.length = 0;
      lockedGaps.length = 0;
    } else {
      publish(now);
    }

    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  return {
    stop: () => {
      stopped = true;
      cancelAnimationFrame(raf);
      source.disconnect();
      highpass.disconnect();
      lowpass.disconnect();
      kickAnalyser.disconnect();
      roomAnalyser.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close().catch(() => undefined);
    },
  };
}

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
const LOCK_SEND_MS = 250;
const LOST_BEAT_MS = 2600;

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? null;
}

export function steadyBeatFromOnsets(
  onsets: number[]
): { bpm: number; beatZero: number } | null {
  if (onsets.length < MIN_ONSETS_TO_LOCK) return null;
  const gaps = onsets
    .slice(1)
    .map((time, index) => time - onsets[index]!)
    .filter((gap) => gap >= 333 && gap <= 1500);
  if (gaps.length < MIN_ONSETS_TO_LOCK - 1) return null;
  const gap = median(gaps);
  if (!gap) return null;
  const steady = gaps.filter((value) => Math.abs(value - gap) <= gap * 0.12);
  if (steady.length < Math.ceil(gaps.length * 0.7)) return null;
  const bpm = Math.round(60000 / gap);
  if (bpm < MIN_BPM || bpm > MAX_BPM) return null;
  return { bpm, beatZero: onsets[onsets.length - 1]! };
}

export function nearestBeatDrift(now: number, beatZero: number, period: number): number {
  const phase = ((now - beatZero) % period + period) % period;
  return phase > period / 2 ? phase - period : phase;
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
      autoGainControl: true,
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
  kickAnalyser.fftSize = 2048;
  kickAnalyser.smoothingTimeConstant = 0.15;
  const roomAnalyser = ctx.createAnalyser();
  roomAnalyser.fftSize = 2048;
  roomAnalyser.smoothingTimeConstant = 0.2;
  source.connect(highpass);
  highpass.connect(lowpass);
  lowpass.connect(kickAnalyser);
  source.connect(roomAnalyser);

  const kickBins = new Uint8Array(kickAnalyser.frequencyBinCount);
  const roomBins = new Uint8Array(roomAnalyser.frequencyBinCount);
  const kickHistory: number[] = [];
  const onsets: number[] = [];
  let lastOnset = 0;
  let lastKickEnergy = 0;
  let lockedBpm = 0;
  let beatZeroLocal = 0;
  let lastOnGridKick = 0;
  let raf = 0;
  let stopped = false;
  let lastSent = 0;
  const hzPerBin = ctx.sampleRate / kickAnalyser.fftSize;
  const kickEndBin = Math.max(4, Math.ceil(180 / hzPerBin));
  const crowdStartBin = Math.max(kickEndBin + 1, Math.ceil(400 / hzPerBin));

  const publish = (now: number) => {
    if (!lockedBpm || !beatZeroLocal) return;
    if (now - lastSent < LOCK_SEND_MS) return;
    lastSent = now;
    input.onUpdate({
      bpm: lockedBpm,
      beatZeroServerMs: Math.round(beatZeroLocal + input.clockOffsetMs()),
    });
  };

  const tick = () => {
    if (stopped) return;
    kickAnalyser.getByteFrequencyData(kickBins);
    roomAnalyser.getByteFrequencyData(roomBins);
    const kickEnergy = bandAverage(kickBins, 1, kickEndBin);
    const crowdEnergy = bandAverage(roomBins, crowdStartBin, roomBins.length);
    const roomEnergy = bandAverage(roomBins, 1, roomBins.length);
    kickHistory.push(kickEnergy);
    if (kickHistory.length > 48) kickHistory.shift();
    const kickAvg =
      kickHistory.reduce((sum, n) => sum + n, 0) / Math.max(1, kickHistory.length);
    const now = Date.now();
    const kickRise = kickEnergy - lastKickEnergy;
    lastKickEnergy = kickEnergy;
    const kickShare = kickEnergy / Math.max(1, roomEnergy);
    const musicLike = kickShare >= 0.22 && kickEnergy >= crowdEnergy * 0.72;
    const minGap = lockedBpm > 0 ? Math.max(280, (60000 / lockedBpm) * 0.55) : 300;
    const onset =
      kickHistory.length > 10 &&
      musicLike &&
      kickRise > 6 &&
      kickEnergy > Math.max(22, kickAvg * 1.38) &&
      now - lastOnset > minGap;

    if (onset) {
      lastOnset = now;
      if (lockedBpm && beatZeroLocal) {
        const period = 60000 / lockedBpm;
        const drift = nearestBeatDrift(now, beatZeroLocal, period);
        if (Math.abs(drift) <= period * 0.22) {
          beatZeroLocal += drift * 0.28;
          lastOnGridKick = now;
        }
      } else {
        onsets.push(now);
        if (onsets.length > 16) onsets.shift();
        const locked = steadyBeatFromOnsets(onsets);
        if (locked) {
          lockedBpm = locked.bpm;
          beatZeroLocal = locked.beatZero;
          lastOnGridKick = now;
        }
      }
    }

    if (lockedBpm && lastOnGridKick && now - lastOnGridKick > LOST_BEAT_MS) {
      lockedBpm = 0;
      beatZeroLocal = 0;
      onsets.length = 0;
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

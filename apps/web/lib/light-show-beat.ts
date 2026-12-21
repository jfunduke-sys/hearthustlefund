export type BeatListenUpdate = {
  bpm: number;
  beatZeroServerMs: number;
};

type BeatListener = {
  stop: () => void;
};

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? null;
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
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.2;
  source.connect(analyser);

  const bins = new Uint8Array(analyser.frequencyBinCount);
  const prevBins = new Uint8Array(analyser.frequencyBinCount);
  const fluxHistory: number[] = [];
  const onsets: number[] = [];
  let lastOnset = 0;
  let lockedBpm = 0;
  let beatZeroLocal = 0;
  let raf = 0;
  let stopped = false;
  let lastSent = 0;

  const tick = () => {
    if (stopped) return;
    analyser.getByteFrequencyData(bins);
    let flux = 0;
    const bassBins = Math.min(20, bins.length);
    for (let i = 1; i < bassBins; i++) {
      const next = bins[i] ?? 0;
      const prev = prevBins[i] ?? 0;
      if (next > prev) flux += next - prev;
      prevBins[i] = next;
    }
    fluxHistory.push(flux);
    if (fluxHistory.length > 48) fluxHistory.shift();
    const avg =
      fluxHistory.reduce((sum, n) => sum + n, 0) / Math.max(1, fluxHistory.length);
    const now = Date.now();
    const minGap = lockedBpm > 0 ? Math.max(280, (60000 / lockedBpm) * 0.55) : 300;
    const onset =
      fluxHistory.length > 10 &&
      flux > Math.max(18, avg * 1.55) &&
      now - lastOnset > minGap;

    if (onset) {
      lastOnset = now;
      onsets.push(now);
      if (onsets.length > 16) onsets.shift();
      const gaps = onsets
        .slice(1)
        .map((t, i) => t - onsets[i]!)
        .filter((gap) => gap >= 333 && gap <= 1500);
      const gap = median(gaps);
      if (gap && onsets.length >= 4) {
        const measured = Math.round(60000 / gap);
        if (measured >= 40 && measured <= 180) {
          lockedBpm = lockedBpm
            ? Math.round(lockedBpm * 0.72 + measured * 0.28)
            : measured;
          const period = 60000 / lockedBpm;
          if (!beatZeroLocal) {
            beatZeroLocal = now;
          } else {
            const phase = ((now - beatZeroLocal) % period + period) % period;
            const drift = phase > period / 2 ? phase - period : phase;
            if (Math.abs(drift) < period * 0.28) {
              beatZeroLocal += drift * 0.35;
            } else {
              beatZeroLocal = now;
            }
          }
          if (now - lastSent > 220) {
            lastSent = now;
            input.onUpdate({
              bpm: lockedBpm,
              beatZeroServerMs: Math.round(beatZeroLocal + input.clockOffsetMs()),
            });
          }
        }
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

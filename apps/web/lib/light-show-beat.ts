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
  analyser.smoothingTimeConstant = 0.35;
  source.connect(analyser);

  const bins = new Uint8Array(analyser.frequencyBinCount);
  const history: number[] = [];
  const onsets: number[] = [];
  let lastOnset = 0;
  let raf = 0;
  let stopped = false;
  let lastSent = 0;

  const tick = () => {
    if (stopped) return;
    analyser.getByteFrequencyData(bins);
    let bass = 0;
    const bassBins = Math.min(24, bins.length);
    for (let i = 1; i < bassBins; i++) bass += bins[i] ?? 0;
    const energy = bass / bassBins;
    history.push(energy);
    if (history.length > 43) history.shift();
    const avg =
      history.reduce((sum, n) => sum + n, 0) / Math.max(1, history.length);
    const now = Date.now();
    const onset =
      history.length > 12 &&
      energy > Math.max(28, avg * 1.38) &&
      now - lastOnset > 280;

    if (onset) {
      lastOnset = now;
      onsets.push(now);
      if (onsets.length > 12) onsets.shift();
      const gaps = onsets
        .slice(1)
        .map((t, i) => t - onsets[i]!)
        .filter((gap) => gap >= 320 && gap <= 1500);
      const gap = median(gaps);
      if (gap && onsets.length >= 4 && now - lastSent > 450) {
        const bpm = Math.round(60000 / gap);
        if (bpm >= 40 && bpm <= 168) {
          lastSent = now;
          input.onUpdate({
            bpm,
            beatZeroServerMs: Math.round(now + input.clockOffsetMs()),
          });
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

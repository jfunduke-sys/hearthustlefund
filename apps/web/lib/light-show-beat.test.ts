import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  estimateBeatZeroFromOdf,
  estimateTempoFromOdf,
  kickBandDb,
  kickBandFlux,
} from "./light-show-beat";

function pulseOdf(bpm: number, hopMs: number, seconds: number, phaseHops = 0): number[] {
  const periodHops = Math.round(60000 / bpm / hopMs);
  const length = Math.round((seconds * 1000) / hopMs);
  return Array.from({ length }, (_, i) =>
    (i - phaseHops + periodHops * 8) % periodHops === 0 ? 1 : 0.04
  );
}

describe("kick band detection", () => {
  it("rises on kick and stomp energy and ignores the snare band", () => {
    const sampleRate = 48000;
    const fftSize = 1024;
    const bins = fftSize / 2;
    const quiet = new Float32Array(bins).fill(-90);
    const kick = new Float32Array(bins).fill(-90);
    const stomp = new Float32Array(bins).fill(-90);
    const snare = new Float32Array(bins).fill(-90);
    const hzPerBin = sampleRate / fftSize;
    for (let i = 1; i < bins; i++) {
      const hz = i * hzPerBin;
      if (hz >= 50 && hz <= 120) kick[i] = -20;
      if (hz >= 220 && hz <= 320) stomp[i] = -20;
      if (hz >= 800 && hz <= 2000) snare[i] = -20;
    }
    assert.ok(kickBandFlux(kick, quiet, sampleRate, fftSize) > 0.05);
    assert.ok(kickBandFlux(stomp, quiet, sampleRate, fftSize) > 0.02);
    assert.equal(kickBandFlux(snare, quiet, sampleRate, fftSize), 0);
    assert.ok(kickBandDb(kick, sampleRate, fftSize) > kickBandDb(quiet, sampleRate, fftSize));
  });
});

describe("tempo prior", () => {
  it("locks a 120 BPM kick train", () => {
    const hopMs = 12;
    const odf = pulseOdf(120, hopMs, 6);
    const tempo = estimateTempoFromOdf(odf, hopMs);
    assert.ok(tempo);
    assert.ok(Math.abs((tempo?.bpm ?? 0) - 120) < 3);
  });

  it("estimates beat phase from the onset train", () => {
    const hopMs = 12;
    const phaseHops = 7;
    const odf = pulseOdf(120, hopMs, 6, phaseHops);
    const tempo = estimateTempoFromOdf(odf, hopMs);
    assert.ok(tempo);
    const now = 10_000;
    const beatZero = estimateBeatZeroFromOdf(odf, hopMs, tempo!.periodMs, now);
    assert.ok(beatZero != null);
    const hopsSinceBeat = (odf.length - 1 - phaseHops) % Math.round(tempo!.periodMs / hopMs);
    const expected = now - hopsSinceBeat * hopMs;
    assert.ok(Math.abs((beatZero ?? 0) - expected) < hopMs * 1.5);
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  beatCaptureErrorMessage,
  createLiveBeatTracker,
  estimateBeatZeroFromOdf,
  estimateTempoFromOdf,
  kickBandDb,
  kickBandFlux,
  rhythmBandFlux,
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
    assert.ok(rhythmBandFlux(snare, quiet, sampleRate, fftSize) > 0.05);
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

  it("can lock from about two seconds of beats", () => {
    const hopMs = 12;
    const odf = pulseOdf(120, hopMs, 2.2);
    const tempo = estimateTempoFromOdf(odf, hopMs);
    assert.ok(tempo);
    assert.ok(Math.abs((tempo?.bpm ?? 0) - 120) < 4);
  });

  it("can lock from about 1.3 seconds of beats", () => {
    const hopMs = 12;
    const odf = pulseOdf(120, hopMs, 1.3);
    const tempo = estimateTempoFromOdf(odf, hopMs);
    assert.ok(tempo);
    assert.ok(Math.abs((tempo?.bpm ?? 0) - 120) < 5);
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

describe("live beat tracker", () => {
  it("locks digital audio and sends flashes on the song beat", () => {
    const hopMs = 12;
    const tracker = createLiveBeatTracker({
      source: "computer",
      hopMs,
      clockOffsetMs: () => 0,
      detectLatencyMs: 0,
    });
    const hits: Array<{ at: number; playAt: number }> = [];
    const period = 500;
    for (let now = 0; now <= 8000; now += hopMs) {
      const phase = now % period;
      const onBeat = phase < hopMs || period - phase < hopMs;
      const emitted = tracker.pushHop(now, {
        flux: onBeat ? 1 : 0.03,
        bassFlux: onBeat ? 0.8 : 0.01,
        rms: 0.08,
      });
      for (const hit of emitted) hits.push({ at: now, playAt: hit.playAtServerMs });
    }
    assert.ok(tracker.lockedBpm() > 110 && tracker.lockedBpm() < 130);
    const earlyTracker = createLiveBeatTracker({
      source: "computer",
      hopMs,
      clockOffsetMs: () => 0,
      detectLatencyMs: 0,
    });
    for (let now = 0; now <= 1800; now += hopMs) {
      const onBeat = now % period < hopMs || period - (now % period) < hopMs;
      earlyTracker.pushHop(now, {
        flux: onBeat ? 1 : 0.03,
        bassFlux: onBeat ? 0.8 : 0.01,
        rms: 0.08,
      });
    }
    assert.ok(
      earlyTracker.lockedBpm() > 110 && earlyTracker.lockedBpm() < 130,
      "tracker should lock within about two seconds"
    );
    const lockedHits = hits.filter((hit) => hit.at >= 4000);
    assert.ok(lockedHits.length >= 6);
    for (const hit of lockedHits) {
      const drift = Math.abs(((hit.playAt % period) + period) % period);
      const nearest = Math.min(drift, period - drift);
      assert.ok(nearest < 40, `flash at ${hit.playAt} missed the beat`);
      assert.ok(hit.playAt - hit.at <= 400, "flash was not sent ahead of the beat");
    }
  });

  it("stops flashing when digital audio goes silent", () => {
    const hopMs = 12;
    const tracker = createLiveBeatTracker({
      source: "computer",
      hopMs,
      clockOffsetMs: () => 0,
      detectLatencyMs: 0,
    });
    for (let now = 0; now <= 5000; now += hopMs) {
      const onBeat = now % 500 < hopMs;
      tracker.pushHop(now, {
        flux: onBeat ? 1 : 0.03,
        bassFlux: onBeat ? 0.8 : 0.01,
        rms: 0.08,
      });
    }
    const silentHits: number[] = [];
    for (let now = 5012; now <= 7500; now += hopMs) {
      silentHits.push(
        ...tracker.pushHop(now, { flux: 0.001, rms: 0.0002 }).map((hit) => hit.playAtServerMs)
      );
    }
    const lateSilent = silentHits.filter((playAt) => playAt > 6200);
    assert.equal(lateSilent.length, 0);
  });

  it("pauses predicted flashes when drums drop out but the song stays loud", () => {
    const hopMs = 12;
    const tracker = createLiveBeatTracker({
      source: "computer",
      hopMs,
      clockOffsetMs: () => 0,
      detectLatencyMs: 0,
    });
    for (let now = 0; now <= 5000; now += hopMs) {
      const onBeat = now % 500 < hopMs;
      tracker.pushHop(now, {
        flux: onBeat ? 1 : 0.03,
        bassFlux: onBeat ? 0.8 : 0.01,
        rms: 0.08,
      });
    }
    assert.ok(tracker.lockedBpm() > 110 && tracker.lockedBpm() < 130);
    const dropoutHits: number[] = [];
    for (let now = 5012; now <= 8000; now += hopMs) {
      dropoutHits.push(
        ...tracker
          .pushHop(now, { flux: 0.02, bassFlux: 0.005, rms: 0.08 })
          .map((hit) => hit.playAtServerMs)
      );
    }
    const lateDropout = dropoutHits.filter((playAt) => playAt > 5900);
    assert.equal(lateDropout.length, 0);
  });
});

describe("beat capture errors", () => {
  it("explains a blocked microphone", () => {
    const denied = Object.assign(new Error("Permission denied by user"), { name: "NotAllowedError" });
    assert.match(beatCaptureErrorMessage(denied, "microphone"), /needs microphone access/);
    assert.match(beatCaptureErrorMessage(denied, "computer"), /Chrome needs permission/);
    assert.equal(beatCaptureErrorMessage(new Error("Custom"), "microphone"), "Custom");
  });
});

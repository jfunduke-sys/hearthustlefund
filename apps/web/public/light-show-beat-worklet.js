/* Beat Flash audio processor. Runs on the audio thread so listening continues
 * when the organizer switches to the music tab. */
class LightShowBeatProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.fftSize = 1024;
    this.hop = 512;
    this.buffer = new Float32Array(this.fftSize);
    this.filled = 0;
    this.window = new Float32Array(this.fftSize);
    this.real = new Float32Array(this.fftSize);
    this.imag = new Float32Array(this.fftSize);
    this.prevMag = new Float32Array(this.fftSize / 2);
    for (let i = 0; i < this.fftSize; i++) {
      this.window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (this.fftSize - 1)));
    }
  }

  process(inputs) {
    const channels = inputs[0];
    const left = channels && channels[0];
    if (!left) return true;
    const right = channels.length > 1 ? channels[1] : null;
    for (let i = 0; i < left.length; i++) {
      const sample = right
        ? ((left[i] || 0) + (right[i] || 0)) * 0.5
        : left[i] || 0;
      this.buffer[this.filled] = sample;
      this.filled += 1;
      if (this.filled >= this.fftSize) {
        this.analyze();
        this.buffer.copyWithin(0, this.hop);
        this.filled = this.fftSize - this.hop;
      }
    }
    return true;
  }

  analyze() {
    const n = this.fftSize;
    let rmsSum = 0;
    for (let i = 0; i < n; i++) {
      const sample = this.buffer[i];
      rmsSum += sample * sample;
      this.real[i] = sample * this.window[i];
      this.imag[i] = 0;
    }
    this.fft(this.real, this.imag);

    const hzPerBin = sampleRate / n;
    const bins = n / 2;
    let flux = 0;
    let bassFlux = 0;
    for (let i = 1; i < bins; i++) {
      const re = this.real[i];
      const im = this.imag[i];
      const mag = Math.log1p(Math.sqrt(re * re + im * im));
      const rise = mag - this.prevMag[i];
      this.prevMag[i] = mag;
      if (rise <= 0) continue;
      const hz = i * hzPerBin;
      if (hz < 40 || hz > 8000) continue;
      const weight =
        hz <= 180 ? 1 : hz <= 500 ? 0.86 : hz <= 2000 ? 0.7 : 0.34;
      flux += rise * weight;
      if (hz <= 180) bassFlux += rise;
    }

    this.port.postMessage({
      type: "hop",
      currentTime,
      flux,
      bassFlux,
      rms: Math.sqrt(rmsSum / n),
    });
  }

  fft(real, imag) {
    const n = real.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        const tmpRe = real[i];
        real[i] = real[j];
        real[j] = tmpRe;
        const tmpIm = imag[i];
        imag[i] = imag[j];
        imag[j] = tmpIm;
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len;
      const wlenRe = Math.cos(ang);
      const wlenIm = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let wRe = 1;
        let wIm = 0;
        for (let j = 0; j < len / 2; j++) {
          const even = i + j;
          const odd = even + len / 2;
          const vRe = real[odd] * wRe - imag[odd] * wIm;
          const vIm = real[odd] * wIm + imag[odd] * wRe;
          const uRe = real[even];
          const uIm = imag[even];
          real[even] = uRe + vRe;
          imag[even] = uIm + vIm;
          real[odd] = uRe - vRe;
          imag[odd] = uIm - vIm;
          const nextWRe = wRe * wlenRe - wIm * wlenIm;
          wIm = wRe * wlenIm + wIm * wlenRe;
          wRe = nextWRe;
        }
      }
    }
  }
}

registerProcessor("light-show-beat", LightShowBeatProcessor);

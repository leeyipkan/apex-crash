/**
 * Fully synthesised audio: no external files. A saw/triangle engine stack with
 * an exhaust-noise layer, turbo-ish filtered noise, tyre squeal and wind, all
 * driven by live telemetry. The AudioContext is only created from a user
 * gesture (clicking "Enter Start Park") to satisfy autoplay policies.
 */
export class AudioManager {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.compressor = null;
    this.engine = null;
    this.noiseBuffer = null;
    this.enabled = true;
    this.running = false;
    this.ready = false;
    this.shiftTimer = 0;
    this.lastCollisionAt = -10;
  }

  async unlock() {
    if (!this.enabled) return false;
    try {
      if (!this.ctx) {
        const Ctor = window.AudioContext || window.webkitAudioContext;
        if (!Ctor) return false;
        this.ctx = new Ctor();
        this.build();
      }
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      return true;
    } catch {
      return false;
    }
  }

  build() {
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.0001;
    this.master.connect(ctx.destination);

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -18;
    this.compressor.knee.value = 22;
    this.compressor.ratio.value = 5;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.24;
    this.compressor.connect(this.master);

    // White noise source buffer reused by exhaust, wind, tyres and impacts.
    const length = Math.floor(ctx.sampleRate * 2.2);
    this.noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let seed = 0x9e3779b9;
    for (let i = 0; i < length; i += 1) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = (seed / 4294967296) * 2 - 1;
    }

    const engineOut = ctx.createGain();
    engineOut.gain.value = 0.0001;
    engineOut.connect(this.compressor);

    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 420;
    engineFilter.Q.value = 0.7;
    engineFilter.connect(engineOut);

    const engineSum = ctx.createGain();
    engineSum.gain.value = 1;
    engineSum.connect(engineFilter);

    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.value = 38;
    const gainA = ctx.createGain();
    gainA.gain.value = 0.42;
    oscA.connect(gainA).connect(engineSum);

    const oscB = ctx.createOscillator();
    oscB.type = 'sawtooth';
    oscB.frequency.value = 76;
    oscB.detune.value = 6;
    const gainB = ctx.createGain();
    gainB.gain.value = 0.2;
    oscB.connect(gainB).connect(engineSum);

    const oscC = ctx.createOscillator();
    oscC.type = 'triangle';
    oscC.frequency.value = 19;
    const gainC = ctx.createGain();
    gainC.gain.value = 0.26;
    oscC.connect(gainC).connect(engineSum);

    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.value = 19;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.16;
    subOsc.connect(subGain).connect(engineOut);

    // Exhaust turbulence
    const exhaust = ctx.createBufferSource();
    exhaust.buffer = this.noiseBuffer;
    exhaust.loop = true;
    const exhaustFilter = ctx.createBiquadFilter();
    exhaustFilter.type = 'bandpass';
    exhaustFilter.frequency.value = 130;
    exhaustFilter.Q.value = 0.7;
    const exhaustGain = ctx.createGain();
    exhaustGain.gain.value = 0.09;
    exhaust.connect(exhaustFilter).connect(exhaustGain).connect(engineSum);

    // Turbo / induction hiss (filtered noise)
    const induction = ctx.createBufferSource();
    induction.buffer = this.noiseBuffer;
    induction.loop = true;
    induction.playbackRate.value = 1.3;
    const inductionFilter = ctx.createBiquadFilter();
    inductionFilter.type = 'bandpass';
    inductionFilter.frequency.value = 1900;
    inductionFilter.Q.value = 1.4;
    const inductionGain = ctx.createGain();
    inductionGain.gain.value = 0.0001;
    induction.connect(inductionFilter).connect(inductionGain).connect(this.compressor);

    // Tyre squeal
    const squeal = ctx.createBufferSource();
    squeal.buffer = this.noiseBuffer;
    squeal.loop = true;
    squeal.playbackRate.value = 1.7;
    const squealFilter = ctx.createBiquadFilter();
    squealFilter.type = 'bandpass';
    squealFilter.frequency.value = 1750;
    squealFilter.Q.value = 2.2;
    const squealGain = ctx.createGain();
    squealGain.gain.value = 0.0001;
    squeal.connect(squealFilter).connect(squealGain).connect(this.compressor);

    // Wind rush
    const wind = ctx.createBufferSource();
    wind.buffer = this.noiseBuffer;
    wind.loop = true;
    wind.playbackRate.value = 0.8;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'highpass';
    windFilter.frequency.value = 720;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.0001;
    wind.connect(windFilter).connect(windGain).connect(this.compressor);

    oscA.start();
    oscB.start();
    oscC.start();
    subOsc.start();
    exhaust.start();
    induction.start();
    squeal.start();
    wind.start();

    this.engine = {
      engineOut,
      engineFilter,
      oscA,
      oscB,
      oscC,
      subOsc,
      gainA,
      gainB,
      gainC,
      exhaustFilter,
      exhaustGain,
      inductionFilter,
      inductionGain,
      squealGain,
      squealFilter,
      windGain,
      active: false,
    };
    this.ready = true;
  }

  async start() {
    if (!this.enabled) return;
    const ok = await this.unlock();
    if (!ok || !this.engine) return;
    this.engine.active = true;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(0.55, now, 0.12);
    this.engine.engineOut.gain.setTargetAtTime(0.05, now, 0.08);
  }

  stop() {
    if (!this.ctx || !this.engine) return;
    this.engine.active = false;
    const now = this.ctx.currentTime;
    this.engine.engineOut.gain.setTargetAtTime(0.0001, now, 0.08);
    this.engine.inductionGain.gain.setTargetAtTime(0.0001, now, 0.12);
    this.engine.squealGain.gain.setTargetAtTime(0.0001, now, 0.08);
    this.engine.windGain.gain.setTargetAtTime(0.0001, now, 0.12);
    this.master.gain.setTargetAtTime(0.0001, now, 0.16);
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.ctx || !this.engine) return;
    const now = this.ctx.currentTime;
    if (this.enabled && this.engine.active) {
      this.master.gain.setTargetAtTime(0.55, now, 0.12);
    } else {
      this.master.gain.setTargetAtTime(0.0001, now, 0.08);
    }
  }

  setEngineActive(active) {
    if (!this.engine) {
      if (active) this.start();
      return;
    }
    this.engine.active = active;
    const now = this.ctx.currentTime;
    if (!active) {
      this.engine.engineOut.gain.setTargetAtTime(0.0001, now, 0.1);
      this.engine.inductionGain.gain.setTargetAtTime(0.0001, now, 0.1);
      this.engine.squealGain.gain.setTargetAtTime(0.0001, now, 0.08);
      this.engine.windGain.gain.setTargetAtTime(0.0001, now, 0.12);
    } else if (this.enabled) {
      this.master.gain.setTargetAtTime(0.55, now, 0.12);
    }
  }

  updateEngine(state) {
    if (!this.ctx || !this.engine || !this.engine.active || !this.enabled) return;
    const now = this.ctx.currentTime;
    const { rpmNorm = 0, throttle = 0, speedNorm = 0, slip = 0, nitro = false } = state;
    const base = 27 + rpmNorm * 174;
    const e = this.engine;

    e.oscA.frequency.setTargetAtTime(base, now, 0.035);
    e.oscB.frequency.setTargetAtTime(base * 2.01, now, 0.035);
    e.oscC.frequency.setTargetAtTime(base * 0.5, now, 0.045);
    e.subOsc.frequency.setTargetAtTime(base * 0.5, now, 0.045);

    const cutoff = 260 + rpmNorm * 1350 + throttle * 700;
    e.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.04);
    e.exhaustFilter.frequency.setTargetAtTime(85 + rpmNorm * 240, now, 0.06);
    e.exhaustGain.gain.setTargetAtTime(0.085 + throttle * 0.15, now, 0.06);
    e.inductionFilter.frequency.setTargetAtTime(
      1350 + rpmNorm * 2400 + throttle * 500 + (nitro ? 1100 : 0),
      now,
      0.07
    );
    e.inductionGain.gain.setTargetAtTime(
      (0.004 + throttle * rpmNorm * 0.05) * (nitro ? 2.7 : 1) + (nitro ? 0.028 : 0),
      now,
      nitro ? 0.025 : 0.08
    );
    e.windGain.gain.setTargetAtTime(
      Math.pow(speedNorm, 2.1) * 0.024 * (nitro ? 1.35 : 1),
      now,
      nitro ? 0.05 : 0.1
    );

    const rawSlip = Number.isFinite(slip) ? Math.abs(slip) : 0;
    const squeal = Math.min(1, Math.max(0, (rawSlip - 3.2) / 9)) * Math.min(1, speedNorm * 4);
    e.squealGain.gain.setTargetAtTime(squeal * 0.055, now, 0.055);
    e.squealFilter.frequency.setTargetAtTime(1500 + squeal * 650, now, 0.07);

    if (this.shiftTimer > 0) {
      this.shiftTimer = Math.max(0, this.shiftTimer - 0.016);
      e.engineOut.gain.setTargetAtTime(0.06, now, 0.025);
      return;
    }

    let targetGain = 0.045 + throttle * 0.085 + rpmNorm * 0.045;
    e.engineOut.gain.setTargetAtTime(targetGain, now, 0.055);
  }

  shift() {
    this.shiftTimer = 0.11;
  }

  collision(intensity = 0.5) {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    if (now - this.lastCollisionAt < 0.09) return;
    this.lastCollisionAt = now;
    const strength = Math.min(1, Math.max(0.08, intensity));

    try {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 430 + strength * 500;
      filter.Q.value = 0.7;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.16 * strength + 0.025, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22 + strength * 0.25);
      noise.connect(filter).connect(gain).connect(this.compressor);
      noise.start(now);
      noise.stop(now + 0.55);

      const thump = this.ctx.createOscillator();
      thump.type = 'sine';
      const thumpGain = this.ctx.createGain();
      thump.frequency.setValueAtTime(82 + strength * 28, now);
      thump.frequency.exponentialRampToValueAtTime(32, now + 0.24);
      thumpGain.gain.setValueAtTime(0.0001, now);
      thumpGain.gain.exponentialRampToValueAtTime(0.1 * strength + 0.015, now + 0.012);
      thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
      thump.connect(thumpGain).connect(this.master);
      thump.start(now);
      thump.stop(now + 0.35);
    } catch {
      // Audio is cosmetic; never let an audio failure interrupt driving.
    }
  }

  /** Short UI / start-light click. */
  beep(frequency = 620, duration = 0.12, volume = 0.1) {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    try {
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.value = frequency;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(volume, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain).connect(this.master);
      osc.start(now);
      osc.stop(now + duration + 0.03);
    } catch {
      // Audio is cosmetic.
    }
  }

  /** Massive crash: low boom, tearing metal noise and a long decay. */
  crashBoom() {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    try {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2400, now);
      filter.frequency.exponentialRampToValueAtTime(180, now + 1.1);
      filter.Q.value = 0.6;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.44, now + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);
      noise.connect(filter).connect(gain).connect(this.compressor);
      noise.start(now);
      noise.stop(now + 2.4);

      const sub = this.ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(92, now);
      sub.frequency.exponentialRampToValueAtTime(23, now + 0.9);
      const subGain = this.ctx.createGain();
      subGain.gain.setValueAtTime(0.0001, now);
      subGain.gain.exponentialRampToValueAtTime(0.38, now + 0.02);
      subGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.4);
      sub.connect(subGain).connect(this.master);
      sub.start(now);
      sub.stop(now + 1.5);

      const ring = this.ctx.createOscillator();
      ring.type = 'triangle';
      ring.frequency.setValueAtTime(520, now + 0.02);
      ring.frequency.exponentialRampToValueAtTime(190, now + 1.6);
      const ringGain = this.ctx.createGain();
      ringGain.gain.setValueAtTime(0.0001, now);
      ringGain.gain.exponentialRampToValueAtTime(0.07, now + 0.05);
      ringGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.9);
      ring.connect(ringGain).connect(this.compressor);
      ring.start(now + 0.02);
      ring.stop(now + 2.0);
    } catch {
      // Audio is cosmetic; never interrupt the crash sequence.
    }
  }

  suspend() {
    if (!this.ctx) return;
    this.ctx.suspend().catch(() => {});
  }

  resume() {
    if (!this.ctx) return;
    this.ctx.resume().catch(() => {});
  }
}
